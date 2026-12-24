// The kind on a real server with a stand-in agent: a turn that ends with nobody watching, and who may start programs.
import assert from "node:assert/strict";
import { chmod, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Ctx,
	type PiRoamPrincipal,
	type Reference,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { person, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type AcpSessionId, AcpSessionKind } from "../contract.ts";

/** The repository, as it is installed: its dependencies are at its top. */
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const FAKE = fileURLToPath(new URL("fake-agent.mjs", import.meta.url));

const PATH = process.env.PATH;

let t: TestServer;
let pi: WorkspaceId;
let folder: string;
beforeEach(async () => {
	folder = await realpath(await mkdtemp(path.join(tmpdir(), "acp-")));
	// Antigravity's command, first on the PATH: the stand-in.
	const command = path.join(folder, "agy");
	await writeFile(command, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}"\n`);
	await chmod(command, 0o755);
	process.env.PATH = `${folder}:${PATH}`;
	t = await testServer({ plugins: [ROOT] }, context);
	pi = await t.host.root(async (ctx) => {
		await until(
			(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
			(thing) => thing !== "",
			within("This device", ctx),
		);
		return (await ctx.get(Things, {})).pi({}, ctx);
	}, context);
});
afterEach(async () => {
	await t?.close(context);
	process.env.PATH = PATH;
	await rm(folder, { recursive: true, force: true });
});

const make = (by: PiRoamPrincipal, at = folder) =>
	t.host.root(
		async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: pi });
			const { thing } = await place.makeThing!(
				{ kind: AcpSessionKind.name, name: "Test", input: { agent: "antigravity", folder: at } },
				ctx,
			);
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- just made, of this kind.
			return thing as AcpSessionId;
		},
		context,
		{ principal: by },
	);

const holding = <T>(
	who: PiRoamPrincipal,
	thing: AcpSessionId,
	act: (ref: Reference<typeof AcpSessionKind.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
) =>
	t.host.root(async (ctx) => act(await ctx.get(AcpSessionKind.contract, { workspace: pi, thing }), ctx), context, {
		principal: who,
	});

it("finishes a turn nobody watches", async () => {
	const ann = await person(t, { name: "Ann", in: [pi] }, context);
	const session = await make(ann);
	await holding(ann, session, (ref, ctx) => ref.send!({ text: "slow" }, ctx));
	await new Promise((resolve) => setTimeout(resolve, 1_500));
	await holding(ann, session, async (ref, ctx) => {
		const { rows } = await until(ref.items!, ({ rows: all }) => all.length === 2, within("both rows", ctx));
		assert.deepEqual(
			rows.map(({ text }) => text),
			["Hello from the agent", "slow"],
		);
		assert.equal(rows[1]?.from?.name, "Ann");
		assert.equal(ref.live!.value.error, "");
	});
});

it("starts nothing for a person without Use of This device", async () => {
	const ann = await person(t, { name: "Ann", in: [pi] }, context);
	const ben = await person(t, { name: "Ben", in: [pi], role: "participant" }, context);
	const session = await make(ann);
	await assert.rejects(make(ben));
	await holding(ben, session, async (ref, ctx) => {
		await assert.rejects(async () => ref.send!({ text: "hi" }, ctx));
		await assert.rejects(async () => ref.wake!(ctx));
	});
});

it("refuses a folder that is not there", async () => {
	const ann = await person(t, { name: "Ann", in: [pi] }, context);
	await assert.rejects(make(ann, path.join(folder, "missing")), /no folder/);
});

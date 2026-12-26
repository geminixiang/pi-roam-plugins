import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { AgentKind, AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CodingAgentKind } from "../../provider/contract.ts";
import assert from "node:assert/strict";
import { cp, readFile, chmod, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Ctx,
	idOf,
	sessionOf,
	ThingsList,
	uuidv7,
	withTicks,
	type PiRoamPrincipal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type AcpSessionId, AcpSessionKind } from "../../contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FAKE = fileURLToPath(new URL("../fixtures/fake-agent.ts", import.meta.url));

const PATH = process.env.PATH;

let t: TestServer;
let pi: WorkspaceId;
let folder: string;
beforeEach(async () => {
	folder = await realpath(await mkdtemp(path.join(tmpdir(), "acp-")));

	const command = path.join(folder, "agy");
	await writeFile(command, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}"\n`);
	await chmod(command, 0o755);
	process.env.PATH = `${folder}:${PATH}`;
	const plugin = path.join(folder, "plugin");
	await cp(ROOT, plugin, { recursive: true, filter: (source) => path.basename(source) !== "node_modules" });
	for (const dep of ["@agentclientprotocol/sdk", "zod"])
		await cp(path.resolve(ROOT, "../../node_modules", dep), path.join(plugin, "node_modules", dep), {
			recursive: true,
		});
	t = await testServer({ plugins: [plugin] }, context);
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

const make = (by: PagePerson, at = folder) =>
	t.host.root(async (ctx) => {
		const { thing } = await makeThing(
			await ctx.get(Things, {}),
			AcpSessionKind,
			{
				workspace: pi,
				name: "Test",
				input: { agent: "antigravity", folder: at },
				by: { kind: "person", person: by.person },
			},
			ctx,
		);
		return thing;
	}, context);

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

it("keeps archive separate from stopping and reveals new work", async () => {
	const ann = await person(t, { name: "Ann", in: [pi] }, context);
	const session = await make(ann);
	await holding(ann, session, async (ref, ctx) => {
		await ref.send!({ text: "echo" }, ctx);
		await until(ref.activity!, (a) => a.at > 0 && a.state === "succeeded", within("answer", ctx));
		await ref.archiveActivity!({ archived: true }, ctx);
		await until(ref.activity!, (a) => a.archived, within("archive", ctx));
		await ref.send!({ text: "edit" }, ctx);
		await until(ref.activity!, (a) => a.state === "asking" && !a.archived, within("approval", ctx));
		await assert.rejects(ref.archiveActivity!({ archived: true }, ctx));
		await ref.stop!(ctx);
		await until(ref.activity!, (a) => a.state === "succeeded" && !a.archived, within("stop", ctx));
	});
});

for (const prompt of ["normal", "disconnect"])
	it(`native provider submits once at the requested effort: ${prompt}`, async () => {
		const file = path.join(folder, "effects");
		const fixture = fileURLToPath(new URL("../fixtures/drop-agent.ts", import.meta.url));
		await writeFile(path.join(folder, "agy"), `#!/bin/sh\nexec "${process.execPath}" "${fixture}" "${file}"\n`);
		const ann = await owner(t, context);
		const by = { kind: "person", person: ann.person } as const;
		const session = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const { thing: provider } = await makeThing(
				things,
				CodingAgentKind,
				{ workspace: pi, name: "Test", input: { agent: "antigravity" }, by },
				ctx,
			);
			const model = { provider, model: ids.model("default"), thinking: "high" } as const;
			return sessionOf(
				(await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Trial", input: { model }, by }, ctx))
					.workspace,
			);
		}, context);
		const submit = async (text: string, count: number) =>
			(await t.client(ann, context)).root(async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const row = (await until(list.list, (l) => l.rows.length > 0, within("agent", ctx))).rows[0];
				const thing = idOf(AgentKind, row);
				assert.ok(thing);
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
				const main = await until(agent.main, (v) => v !== null, within("conversation", ctx));
				assert.ok(main);
				const feed = await ctx.get(AgentConversation, { session, conversation: main });
				const send = withTicks(feed, "send");
				const read = withTicks(feed, "read");
				assert.ok(send && read);
				await send.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
				const settled = (await until(
					read.view,
					(value) => {
						const view = value as ConversationView | null;
						return (
							view?.docs["pi.live"]?.run === undefined &&
							view !== null &&
							view.entries.filter((entry) => entry.kind === "pi.assistant").length >= count
						);
					},
					within("terminal response", ctx),
				)) as ConversationView;
				const answers = settled.entries.flatMap((entry) => entry.model ?? []).filter((m) => m.role === "assistant");
				assert.equal(answers.length, count);
				return answers.at(-1);
			}, context);
		const first = await submit(prompt, 1);
		assert.equal(await readFile(file, "utf8"), "high\n");
		assert.equal(first?.stopReason, prompt === "normal" ? "stop" : "aborted");
		if (prompt === "disconnect") {
			assert.match(first?.errorMessage ?? "", /outcome unknown/i);
			t = await t.restart(context);
			const next = await submit("new message", 2);
			assert.equal(next?.stopReason, "stop");
			assert.equal(await readFile(file, "utf8"), "high\nhigh\n");
		}
	});

import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { AgentKind, AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { AcpUsage, AcpUsageV1 } from "../../provider/usage.ts";
import { CodingAgentKind } from "../../provider/contract.ts";
import assert from "node:assert/strict";
import { cp, readFile, chmod, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	sessionOf,
	ThingsList,
	uuidv7,
	withTicks,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, type PagePerson, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { AcpSessionKind } from "../../contract.ts";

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

it("rejects standalone creation even for an owner with a working device", async () => {
	await assert.rejects(make(await owner(t, context)), /read-only/);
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
		if (prompt === "normal") {
			await (
				await t.client(ann, context)
			).root(async (ctx) => {
				const usage = withTicks(await ctx.get(AcpUsage, { session }), "read");
				assert.ok(usage);
				assert.deepEqual(usage.rows.value, []);
				assert.equal((await submit("normal", 1))?.stopReason, "stop");
				const next = await until(usage.rows, (rows) => rows.length > 0, within("live usage", ctx));
				assert.deepEqual(next, [{ model: "default", input: 12, output: 2, cacheRead: 0, cacheWrite: 0, usd: 0 }]);
				const older = withTicks(await ctx.get(AcpUsageV1, { session }), "read");
				assert.ok(older);
				assert.deepEqual(await older.snapshot({}, ctx), next);
				assert.equal(await readFile(file, "utf8"), "high\n");
			}, context);
			return;
		}
		const first = await submit(prompt, 1);
		assert.equal(await readFile(file, "utf8"), "high\n");
		assert.equal(first?.stopReason, "aborted");
		assert.match(first?.errorMessage ?? "", /outcome unknown/i);
		t = await t.restart(context);
		const next = await submit("new message", 2);
		assert.equal(next?.stopReason, "stop");
		assert.equal(await readFile(file, "utf8"), "high\nhigh\n");
	});

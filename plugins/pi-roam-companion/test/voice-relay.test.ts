import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { callerKey, makeWorkspace, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { CommitChange, ConversationId, EntryId, SubmissionId } from "@earendil-works/pi-roam/v1/worker";
import { isolatedReply } from "../voice/relay-worker.ts";
import { Voice, VoiceHub } from "../voice/contract.ts";
import { unavailable } from "../voice/prompt.ts";
import { VoiceTurn } from "../voice/relay-contract.ts";

it("keeps the released session-scoped Voice v1 contract", () => {
	assert.deepEqual([Voice.version, Voice.fingerprint], [1, "71ce1b5761a621e0"]);
});

it("withholds merged answers even when the other input was a background notification", () => {
	const conversationId = 1 as ConversationId;
	const settled = (id: number, requestId: string, answer: number): CommitChange => ({
		type: "submission",
		value: {
			id: id as SubmissionId,
			requestId,
			conversationId,
			type: "input",
			status: "done",
			entry: id as EntryId,
			answer: answer as EntryId,
		},
	});
	const voice = settled(1, "voice", 3);
	const other = settled(2, "background", 3);
	assert.equal(isolatedReply([voice], conversationId, "voice"), 3);
	assert.equal(isolatedReply([voice, other], conversationId, "voice"), undefined);
	assert.equal(isolatedReply([other, voice], conversationId, "voice"), undefined);
	assert.equal(isolatedReply([voice], 2 as ConversationId, "voice"), undefined);
	assert.equal(isolatedReply([other], conversationId, "voice"), undefined);
});

it("relays only this voice submission's final answer in the owner's unshared main conversation", async (t) => {
	const profile = await mkdtemp(join(tmpdir(), "voice-relay-"));
	const before = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = profile;
	t.after(async () => {
		if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = before;
		await rm(profile, { recursive: true, force: true });
	});
	const server = await testServer(
		{ plugins: [TEST_MODEL_PROVIDER, fileURLToPath(new URL("../", import.meta.url))] },
		context,
	);
	try {
		const me = await owner(server, context);
		const parent = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const client = await server.client(me, context);
		await t.test("opens the owner hub before any conversation exists", async () => {
			await client.root(async (ctx) => {
				const hub = await ctx.get(VoiceHub, {});
				assert.deepEqual(await hub.status({}, ctx), []);
				await assert.rejects(hub.save({ vendor: "qwen", key: "mock", workspace: "!" }, ctx));
				await assert.rejects(hub.authorize({ vendor: "qwen", offer: "" }, ctx));
			}, context);
		});
		const provider = await testModelProvider(
			server,
			{
				workspace: parent,
				by: me,
				script: [
					"Background report",
					callAnswer("codemode", { code: "return 'internal tool result'" }),
					"Answer one.",
					"Answer two.",
				],
			},
			context,
		);
		const makeSession = (name: string, modelProvider: typeof provider, shared: boolean) =>
			server.host.root(async (ctx) => {
				const { workspace } = await makeWorkspace(
					await ctx.get(Things, {}),
					SessionWorkspace,
					{
						workspace: parent,
						name,
						input: { shared, model: { provider: modelProvider, model: ids.model("faux-1"), thinking: "off" } },
						by: { kind: "person", person: me.person },
					},
					ctx,
				);
				return sessionOf(workspace);
			}, context);
		const session = await makeSession("Voice", provider, true);
		await client.root(async (ctx) => {
			const voice = await ctx.get(Voice, { session });
			const hub = await ctx.get(VoiceHub, {});
			const move = withTicks(await ctx.get(Workspace, { workspace: parent }), "move")!;
			await move.archiveWorkspace({ workspace: session, archived: true }, ctx);
			await assert.rejects(voice.relay({ requestId: "archived", message: "Archived" }, ctx));
			await assert.rejects(hub.relay({ session, requestId: "archived-hub", message: "Archived" }, ctx));
			await move.archiveWorkspace({ workspace: session, archived: false }, ctx);
		}, context);
		await server.host.root(async (ctx) => {
			const control = await ctx.get(SessionControl, { session });
			await control.send(
				{
					author: { kind: "person", person: me.person, name: me.name },
					text: "Background",
					requestId: "background",
				},
				ctx,
			);
		}, context);
		await client.root(async (ctx) => {
			const voice = await ctx.get(Voice, { session });
			await assert.rejects(ctx.get(VoiceTurn, { session }));
			const ask = (requestId: string, message: string) =>
				voice.relay({ requestId, message }, within("voice answer", ctx));
			assert.equal(await ask("one", "Question one"), "Answer one.");
			assert.doesNotMatch(await ask("one", "Question one"), /Answer|Background|internal/);
			assert.equal(await ask("two", "Question two"), "Answer two.");
			const hub = await ctx.get(VoiceHub, {});
			await t.test("routes by session and deduplicates across hub and legacy calls", async () => {
				const second = await makeSession(
					"Second",
					await testModelProvider(
						server,
						{
							workspace: parent,
							by: me,
							name: "Second model",
							script: ["Second session.", "Next turn."],
						},
						context,
					),
					false,
				);
				const turn = { requestId: "one", message: "Question one" };
				assert.equal(await hub.relay({ session, ...turn }, ctx), unavailable);
				assert.equal(await hub.relay({ session: second, ...turn }, ctx), "Second session.");
				assert.equal(await hub.relay({ session: second, ...turn }, ctx), unavailable);
				const legacy = await ctx.get(Voice, { session: second });
				assert.equal(await legacy.relay(turn, ctx), unavailable);
				assert.equal(await legacy.relay({ requestId: "two", message: "Next" }, ctx), "Next turn.");
			});
			const other = await person(server, { name: "Other", in: [session], role: "viewer" }, context);
			await assert.rejects(ask("shared", "No external relay"));
			await assert.rejects(hub.relay({ session, requestId: "shared-hub", message: "Shared" }, ctx));
			const visitor = await server.client(other, context);
			await visitor.root(async (remote) => {
				await assert.rejects(remote.get(Voice, { session }));
				await assert.rejects(remote.get(VoiceHub, {}));
			}, context);
			const share = withTicks(await ctx.get(Workspace, { workspace: session }), "share")!;
			const party = { kind: "person", person: other.person } as const;
			await share.unsetRole({ party }, ctx);
			const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(me) });
			await share.setRole({ party, role: "viewer", thing: access.answer.value!.agentThing }, ctx);
			await assert.rejects(ask("transcript", "Shared transcript"));
			await assert.rejects(hub.relay({ session, requestId: "transcript-hub", message: "Shared transcript" }, ctx));
		}, context);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});

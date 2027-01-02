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
import { Voice } from "../voice/contract.ts";
import { VoiceTurn } from "../voice/relay-contract.ts";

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
		const session = await server.host.root(async (ctx) => {
			const { workspace } = await makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{
					workspace: parent,
					name: "Voice",
					input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
					by: { kind: "person", person: me.person },
				},
				ctx,
			);
			return sessionOf(workspace);
		}, context);
		const client = await server.client(me, context);
		await client.root(async (ctx) => {
			const voice = await ctx.get(Voice, { session });
			const move = withTicks(await ctx.get(Workspace, { workspace: parent }), "move")!;
			await move.archiveWorkspace({ workspace: session, archived: true }, ctx);
			await assert.rejects(voice.relay({ requestId: "archived", message: "Archived" }, ctx));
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
			const other = await person(server, { name: "Other", in: [session], role: "viewer" }, context);
			await assert.rejects(ask("shared", "No external relay"));
			const visitor = await server.client(other, context);
			await visitor.root(async (remote) => {
				await assert.rejects(remote.get(Voice, { session }));
			}, context);
			const share = withTicks(await ctx.get(Workspace, { workspace: session }), "share")!;
			const party = { kind: "person", person: other.person } as const;
			await share.unsetRole({ party }, ctx);
			const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(me) });
			await share.setRole({ party, role: "viewer", thing: access.answer.value!.agentThing }, ctx);
			await assert.rejects(ask("transcript", "Shared transcript"));
		}, context);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});

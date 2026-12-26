import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { Verified } from "../../brief/incremental.ts";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Ctx,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { Reader } from "../../brief/reader-contract.ts";

const testProfile = mkdtempSync(path.join(tmpdir(), "inbox-without-mgrd-"));
process.env.PI_CODING_AGENT_DIR = testProfile;
after(() => rmSync(testProfile, { recursive: true, force: true }));

let t: TestServer;
let owner: PagePerson;
beforeEach(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER, new URL("../..", import.meta.url).pathname] }, context);
	owner = await machineOwner(t, context);
});
afterEach(() => t?.close(context));

const asServer = <T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> => t.host.root(work, context);

async function asking(script: readonly string[]) {
	const workspace = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(t, { workspace, by: owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const by = { kind: "person", person: owner.person } as const;
	const session: SessionId = await asServer(async (ctx) =>
		sessionOf(
			(
				await makeWorkspace(
					await ctx.get(Things, {}),
					SessionWorkspace,
					{ workspace, name: "Reader", input: { model }, by },
					ctx,
				)
			).workspace,
		),
	);
	const question = {
		provider,
		model: "faux-1",
		instructions: "Answer with JSON.",
		input: "字".repeat(60_000),
		requestId: "one",
	};
	return { session, question };
}

it("answers from a conversation of its own", async () => {
	const { session, question } = await asking(['{"turn":"me"}']);
	const { answer } = await asServer(async (ctx) => (await ctx.get(Reader, { session })).ask(question, ctx));
	assert.equal(answer, '{"turn":"me"}');
});

it("runs no tool, whatever the text talks the model into", async () => {
	const { session, question } = await asking([callAnswer("bash", { command: "touch /tmp/inbox-reader-ran" }), "{}"]);
	const { answer } = await asServer(async (ctx) => (await ctx.get(Reader, { session })).ask(question, ctx));
	assert.equal(answer, "{}");
	assert.ok(!existsSync("/tmp/inbox-reader-ran"));
});

it("answers nobody but the server", async () => {
	const { session, question } = await asking(["{}"]);
	const link = await t.client(owner, context);
	await assert.rejects(link.root(async (ctx) => (await ctx.get(Reader, { session })).ask(question, ctx), context));
});

it("commits brief and baseline together and refuses older writes after restart", async () => {
	const { BriefStore } = await import("../../brief/store.ts");
	const url = "https://github.com/a/b/issues/1";
	const brief = {
		url,
		at: "today",
		title: "test",
		repo: "a/b",
		turn: "others",
		who: "ann",
		todo: "wait",
		because: "assigned",
	} as const;
	const baseline = { scope: "a", updatedAt: "1", entries: ["x"] };
	await asServer(async (ctx) => {
		const store = await ctx.get(BriefStore, {});
		await store.commit({ seq: 3, brief, baseline }, ctx);
	});
	t = await t.restart(context);
	await asServer(async (ctx) => {
		const store = await ctx.get(BriefStore, {});
		await store.commit({ seq: 2, brief: { ...brief, title: "stale" }, baseline: { ...baseline, entries: [] } }, ctx);
		assert.deepEqual((await store.previous({ url }, ctx)).prior, { brief, baseline });
		assert.equal((await store.seqOf({ url }, ctx)).seq, 3);
	});
});

it("resumes a native reader after restart and isolates two conversations", async () => {
	const { session, question } = await asking(["one", "two", "three"]);
	const ask = (requestId: string, conversation?: ConversationKey) =>
		asServer(async (ctx) =>
			(await ctx.get(Reader, { session })).turn(
				{ ...question, input: "test", requestId, ...(conversation ? { conversation } : {}) },
				ctx,
			),
		);
	const a = await ask("a");
	const b = await ask("b");
	assert.notEqual(a.conversation, b.conversation);
	assert.equal(a.answer, "one");
	assert.equal(b.answer, "one");
	t = await t.restart(context);
	assert.equal((await ask("a2", a.conversation)).answer, "two");
	assert.equal((await ask("a3", a.conversation)).answer, "three");
	assert.equal((await ask("b2", b.conversation)).answer, "two");
	await assert.rejects(
		asServer(async (ctx) =>
			(await ctx.get(Reader, { session })).turn(
				{ ...question, conversation: a.conversation, instructions: "unrelated instructions" },
				ctx,
			),
		),
	);
});

it("persists the independent ledger across rotation, a failed read, stale delivery and restart", async () => {
	const { BriefStore } = await import("../../brief/store.ts");
	const { continueThread } = await import("../../brief/continuity.ts");
	const promise = {
		owner: "ann",
		action: "check import",
		quote: "I will check",
		acceptance: "green test",
		followUp: "Friday",
	};
	const result = {
		event: "assigned",
		owner: "ann",
		evidence: "I will check",
		todo: "wait",
		because: "assigned",
		summary: "pending",
		decisions: ["test it"],
		limits: ["no deployment"],
		promises: [promise],
	};
	const { session, question } = await asking([
		JSON.stringify(result),
		JSON.stringify({ ...result, event: "accepted", evidence: "", promises: [] }),
	]);
	const url = "https://github.com/a/b/issues/1";
	const thread: Verified = {
		title: "Import",
		url,
		state: "open",
		author: "ann",
		body: "I will check",
		conversation: [],
		assignees: [],
		waitingForReviewFrom: [],
		checkedAt: "today",
		updatedAt: "v1",
		stateReason: null,
		subIssues: null,
		history: [],
	};
	const reader = { provider: question.provider, model: question.model };
	const answer = async (q: Parameters<Parameters<typeof continueThread>[4]>[0]) =>
		asServer(async (ctx) =>
			(await ctx.get(Reader, { session })).turn({ ...reader, ...q, requestId: crypto.randomUUID() }, ctx),
		);
	const a = await continueThread(thread, reader, "bob", undefined, answer);
	const brief = { ...a.brief, url, at: "today", title: "Import", repo: "a/b" };
	await asServer(async (ctx) => {
		const store = await ctx.get(BriefStore, {});
		await store.remember({ seq: 3, brief, memory: { ...a.memory, tokens: 16000 } }, ctx);
		await store.keep({ seq: 4, brief: { ...brief, turn: "unclear" } }, ctx);
		await store.remember({ seq: 2, brief, memory: a.memory }, ctx);
	});
	t = await t.restart(context);
	const { prior } = await asServer(async (ctx) => (await ctx.get(BriefStore, {})).recall({ url }, ctx));
	assert.ok(prior);
	assert.deepEqual(prior.memory.notes.promises, [promise]);
	const b = await continueThread({ ...thread, updatedAt: "v2" }, reader, "bob", prior, answer);
	assert.equal(b.mode, "checkpoint");
	assert.notEqual(b.memory.conversation, a.memory.conversation);
	const d = await continueThread({ ...thread, updatedAt: "v3" }, reader, "bob", b, answer);
	assert.equal(d.mode, "append");
	assert.equal(d.memory.conversation, b.memory.conversation);
	assert.equal(d.brief.turn, "unclear");
	assert.deepEqual(d.memory.notes.promises, [promise]);
});

it(
	"replays independent native conversations across restarts without mixing their histories",
	{ skip: process.env.INBOX_STRESS !== "1", timeout: 900000 },
	async () => {
		const { session, question } = await asking(Array.from({ length: 25 }, (_, i) => String(i)));
		const keys = new Map<number, ConversationKey>();
		for (let i = 0; i < 25; i++) {
			if (i === 8 || i === 16) t = await t.restart(context);
			for (let start = 0; start < 40; start += 4) {
				await Promise.all(
					Array.from({ length: 4 }, async (_, j) => {
						const thread = start + j;
						const prior = keys.get(thread);
						const answer = await asServer(async (ctx) =>
							(await ctx.get(Reader, { session })).turn(
								{
									...question,
									input: `thread ${thread}, update ${i}`,
									requestId: `${thread}:${i}`,
									...(prior ? { conversation: prior } : {}),
								},
								ctx,
							),
						);
						assert.equal(answer.answer, String(i));
						if (prior) assert.equal(answer.conversation, prior);
						keys.set(thread, answer.conversation);
					}),
				);
			}
			assert.equal(new Set(keys.values()).size, 40);
		}
	},
);

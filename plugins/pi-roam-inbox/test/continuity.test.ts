import type { Brief } from "../brief/brief.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { continueThread, type Memory } from "../brief/continuity.ts";
import type { Verified } from "../brief/incremental.ts";
function key(n: number): ConversationKey {
	const k = String(n);
	if (!isKey(k)) throw Error("invalid key");
	return k;
}
function isKey(k: string): k is ConversationKey {
	return checkValue(ConversationKey, k) === undefined;
}
const model = { provider: "test", model: "local" };
const promise = {
	quote: "I will fix the import",
	action: "fix import",
	acceptance: "green test",
	followUp: "Friday",
	owner: "ann",
};
const entry = { by: "ann", said: promise.quote, at: "1", link: "https://github.com/a/b/issues/1#issuecomment-1" };
const first: Verified = {
	title: "Import",
	author: "ann",
	state: "open",
	assignees: ["ann"],
	url: "https://github.com/a/b/issues/1",
	history: [],
	checkedAt: "1",
	updatedAt: "1",
	body: "Test",
	conversation: [entry],
	waitingForReviewFrom: [],
	stateReason: null,
	subIssues: null,
};
const next: Verified = { ...first, conversation: [entry, { by: "tom", at: "2", said: "thanks!" }], updatedAt: "2" };
const fields = {
	event: "claimed",
	owner: "ann",
	evidence: promise.quote,
	todo: "check",
	because: "evidence",
	summary: "Fix pending",
	decisions: ["test"],
	limits: ["no prod"],
	promises: [promise],
};
const response = (n: number, tokens = 500, patch: Record<string, unknown> = {}) => ({
	conversation: key(n),
	tokens,
	answer: JSON.stringify({ ...fields, ...patch }),
});
const begin = (tokens = 500) => continueThread(first, model, "tom", undefined, async () => response(1, tokens));
it("isolates projects, accounts, providers and models", async () => {
	const prior = await begin();
	for (const [thread, reader, login] of [
		[{ ...next, url: first.url + "2" }, model, "tom"],
		[next, model, "ann"],
		[next, { ...model, model: "different" }, "tom"],
		[next, { ...model, provider: "other" }, "tom"],
	] as const) {
		const result = await continueThread(thread, reader, login, prior, async (q) => {
			assert.equal(q.conversation, undefined);
			assert.deepEqual(JSON.parse(q.input).outstanding, []);
			return response(2);
		});
		assert.equal(result.mode, "full");
	}
});
it("fresh conversation on edit, deletion, body change or reorder", async () => {
	const previous = await begin();
	for (const thread of [
		{ ...first, conversation: [] },
		{ ...first, conversation: [{ ...entry, said: "different" }] },
		{ ...next, body: "different" },
		{ ...next, conversation: next.conversation.toReversed() },
	]) {
		const result = await continueThread(thread, model, "tom", previous, async (q) => {
			assert.equal(q.conversation, undefined);
			assert.deepEqual(JSON.parse(q.input).conversation, thread.conversation);
			return response(2);
		});
		assert.equal(result.mode, "full");
	}
});
it("rejects malformed replacement checkpoints without overwriting the last accepted state", async () => {
	const previous = await begin(16000);
	const original = structuredClone(previous);
	for (const answer of [
		"not json",
		"{}",
		JSON.stringify({ turn: "done", who: "", todo: "", because: "closed" }),
		JSON.stringify({ ...fields, summary: "" }),
		JSON.stringify({ ...fields, limits: 42 }),
	]) {
		await assert.rejects(
			continueThread(next, model, "tom", previous, async (q) => {
				assert.equal(q.conversation, undefined);
				return { ...response(2), answer };
			}),
		);
		assert.deepEqual(previous, original);
	}
});
it("a courtesy reply does not resolve an outstanding commitment", async () => {
	const prior = await begin(16000);
	const result = await continueThread(next, model, "tom", prior, async (q) => {
		assert.deepEqual(JSON.parse(q.input).notes, prior.memory.notes);
		return response(2, 600, { event: "accepted", evidence: "", promises: [] });
	});
	assert.equal(result.mode, "checkpoint");
	assert.equal(result.brief.turn, "unclear");
	assert.deepEqual(result.memory.notes.promises, [promise]);
});
it("does not accept invented quotes or repeated entries", async () => {
	const result = await continueThread(first, model, "tom", undefined, async () =>
		response(1, 900, { promises: [{ ...promise, quote: "invented" }] }),
	);
	assert.deepEqual(result.memory.notes.promises, []);
	await assert.rejects(
		continueThread({ ...first, conversation: [entry, entry] }, model, "tom", undefined, async () => response(2)),
		/Duplicate/,
	);
});
it("10,000 updates over 100 independent threads, with retries and checkpoint rotations", async () => {
	let rotations = 0;
	let calls = 0;
	for (let id = 1; id <= 100; id++) {
		let previous: { memory: Memory; brief: Brief } | undefined;
		let thread = { ...first, url: `https://github.com/a/b/issues/${id}` };
		for (let step = 0; step < 100; step++) {
			const current = previous;
			const rotate = !!current && current.memory.tokens >= 16000;
			const result = await continueThread(thread, model, "tom", current, async (q) => {
				calls++;
				const input = JSON.parse(q.input);
				assert.equal(input.conversation.length, 1);
				if (rotate) {
					rotations++;
					assert.equal(q.conversation, undefined);
					assert.deepEqual(input.notes.promises, [promise]);
				} else assert.equal(q.conversation, current?.memory.conversation);
				const n = Number(q.conversation ?? id * 1000 + step);
				return response(n, (step + id) % 13 === 0 ? 16000 : 300, {
					promises: step === 0 ? [promise] : [],
					event: step % 7 === 0 ? "accepted" : "unchanged",
					evidence: "",
				});
			});
			assert.notEqual(result.brief.turn, "done");
			assert.deepEqual(result.memory.notes.promises, [promise]);
			previous = result;
			const repeat = await continueThread({ ...thread, checkedAt: "later" }, model, "tom", previous, async () =>
				assert.fail("duplicate submitted"),
			);
			assert.equal(repeat.mode, "unchanged");
			thread = {
				...thread,
				updatedAt: String(step + 2),
				conversation: [...thread.conversation, { by: "tom", said: `revision ${step}`, at: String(step + 2) }],
			};
		}
	}
	assert.equal(calls, 10000);
	assert.ok(rotations > 700);
});

it("never forwards a removed quotation as if it were current evidence", async () => {
	const prior = await begin();
	const result = await continueThread(
		{ ...first, conversation: [], state: "closed", stateReason: "completed" },
		model,
		"tom",
		prior,
		async (q) => {
			assert.ok(!q.input.includes(promise.quote));
			return response(2, 200, { event: "accepted", evidence: "", promises: [] });
		},
	);
	assert.equal(result.brief.turn, "unclear");
});
it("rebuilds a broken conversation from source instead of resubmitting into a failed context", async () => {
	const prior = await begin();
	const result = await continueThread(
		next,
		model,
		"tom",
		prior,
		async (q) => {
			assert.equal(q.conversation, undefined);
			assert.equal(JSON.parse(q.input).conversation.length, 2);
			return response(2);
		},
		"rebuild",
	);
	assert.equal(result.mode, "full");
	assert.notEqual(result.memory.conversation, prior.memory.conversation);
});
it("refuses closure for open, not-planned or unspecified outcomes", async () => {
	for (const state of ["open", "closed", "merged"] as const)
		for (const stateReason of ["completed", "not_planned", null]) {
			const result = await continueThread({ ...first, state, stateReason }, model, "tom", undefined, async () =>
				response(2, 500, { event: "accepted", evidence: "", promises: [] }),
			);
			assert.equal(
				result.brief.turn,
				state === "merged" || (state === "closed" && stateReason === "completed") ? "done" : "unclear",
			);
		}
});

it("derives identity from the named person or claiming speaker, not the previous assignment", async () => {
	const prior = await begin();
	for (const [said, event, owner, expected] of [
		["@TOM, please take it", "assigned", "@Tom", "tom"],
		["I take over", "claimed", "ann", "bea"],
		["thanks", "unchanged", "", "ann"],
		["nobody is responsible now", "unowned", "", ""],
		["FYI @tom, @bea please handle it", "assigned", "bea", "bea"],
	] as const) {
		const result = await continueThread(
			{ ...first, conversation: [entry, { by: "bea", at: "2", said }] },
			model,
			"tom",
			prior,
			async () => response(1, 400, { event, owner, evidence: said }),
		);
		assert.equal(result.brief.who.toLowerCase(), expected);
		assert.equal(result.brief.turn, expected === "tom" ? "me" : expected ? "others" : "unclear");
	}
});
it("distinguishes direct final acceptance from a partial quote, an outsider or a forwarded claim", async () => {
	const prior = await begin();
	for (const [by, said, evidence, expected] of [
		["ann", "I verified it. Done.", "I verified it. Done.", "done"],
		["ann", "I verified it. Done. But still missing tests.", "I verified it. Done.", "unclear"],
		["bea", "I verified it. Done.", "I verified it. Done.", "unclear"],
		["ann", "> I verified it. Done.", "> I verified it. Done.", "unclear"],
	] as const) {
		const result = await continueThread(
			{ ...first, conversation: [entry, { by, at: "2", said }] },
			model,
			"tom",
			prior,
			async () => response(1, 400, { event: "accepted", evidence }),
		);
		assert.equal(result.brief.turn, expected);
	}
});

it("full reads can locate a commitment before a courtesy reply without guessing its speaker", async () => {
	const result = await continueThread(next, model, "tom", undefined, async (q) => {
		assert.equal(JSON.parse(q.input).mode, "full");
		return response(1);
	});
	assert.equal(result.brief.turn, "others");
	assert.equal(result.brief.who, "ann");
	const ambiguous = await continueThread(
		{ ...next, conversation: [...next.conversation, { by: "sam", at: "3", said: promise.quote }] },
		model,
		"tom",
		undefined,
		async () => response(2),
	);
	assert.equal(ambiguous.brief.turn, "unclear");
});
it("a named assignment before a thank-you survives a full read, not a fabricated quote", async () => {
	const said = "Please have @tom take over.";
	const thread = { ...next, conversation: [{ ...entry, said }, ...next.conversation.slice(1)] };
	for (const evidence of [said, "Please have @tom do something else."]) {
		const result = await continueThread(thread, model, "tom", undefined, async () =>
			response(1, 800, { event: "assigned", owner: "tom", evidence }),
		);
		assert.equal(result.brief.turn, evidence === said ? "me" : "unclear");
	}
});
it("only a direct, active review request on a ready PR independently warrants action", async () => {
	for (const state of ["open", "closed", "merged"] as const)
		for (const draft of [true, false])
			for (const name of ["Tom", "team tom", "other"]) {
				const thread = {
					...first,
					url: "https://github.com/a/b/pull/1",
					state,
					draft,
					waitingForReviewFrom: [name],
				};
				const out = await continueThread(thread, model, "tom", undefined, async () =>
					response(1, 500, { event: "unchanged" }),
				);
				assert.equal(out.brief.turn, state === "open" && !draft && name === "Tom" ? "me" : "unclear");
				assert.equal(out.brief.because.includes("尚未進入正式審查"), state === "open" && draft && name === "Tom");
			}
});
it("assignment does not by itself establish whose turn it is", async () => {
	const result = await continueThread(first, model, "ann", undefined, async () =>
		response(1, 500, { event: "unowned" }),
	);
	assert.equal(result.brief.turn, "unclear");
	assert.match(result.brief.because, /指派/);
});
it("does not carry an open action across closure merely because the final reply was unchanged", async () => {
	const prior = await begin();
	const result = await continueThread(
		{ ...next, state: "closed", stateReason: "duplicate" },
		model,
		"tom",
		prior,
		async () => response(1, 500, { event: "unchanged" }),
	);
	assert.equal(result.brief.turn, "unclear");
});

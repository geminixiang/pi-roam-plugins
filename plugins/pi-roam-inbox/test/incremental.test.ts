import assert from "node:assert/strict";
import { it } from "node:test";
import { evaluateThread, type Verified } from "../brief/incremental.ts";
import { newestThreads } from "../brief/briefer.ts";
const reader = { provider: "test", model: "small" };
const answer = { turn: "others", who: "ann", todo: "wait", because: "assigned" } as const;
const first = { by: "ann", at: "1", said: "initial text" };
const second = { by: "ann", at: "2", said: "new reply" };
const thread: Verified = {
	title: "Test",
	url: "https://github.com/a/b/issues/1",
	body: "x".repeat(8000),
	state: "open",
	author: "bob",
	assignees: [],
	waitingForReviewFrom: [],
	conversation: [first],
	history: [],
	updatedAt: "1",
	checkedAt: "1",
	subIssues: null,
	stateReason: null,
};
const baseline = async () =>
	evaluateThread(thread, reader, "bob", undefined, async (input) => {
		assert.deepEqual(JSON.parse(input), thread);
		return answer;
	});
it("coalesces notification anchors before fetching the latest version", () => {
	const found = newestThreads(
		[2, 1].map((seq) => ({
			seq,
			event: JSON.stringify({
				specversion: "1.0",
				source: "github",
				type: "notification",
				id: String(seq),
				data: { url: `${thread.url}#issuecomment-${seq}` },
			}),
		})),
	);
	assert.deepEqual(
		found.map((x) => [x.url, x.seq]),
		[[thread.url, 2]],
	);
});
it("skips duplicate reads and supplies only appended discussion plus prior brief", async () => {
	const prior = await baseline();
	const same = await evaluateThread({ ...thread, checkedAt: "2" }, reader, "bob", prior, async () =>
		assert.fail("duplicate"),
	);
	assert.deepEqual(same, prior);
	const result = await evaluateThread(
		{ ...thread, conversation: [first, second], updatedAt: "2" },
		reader,
		"bob",
		prior,
		async (input) => {
			const data = JSON.parse(input);
			assert.deepEqual(data.conversation, [second]);
			assert.equal(data.omittedEarlierEntries, 1);
			assert.deepEqual(data.previous, answer);
			assert.ok(!input.includes("initial text"));
			return answer;
		},
	);
	assert.equal(result.baseline.entries.length, 2);
});
it("reads the whole source for edits, deletion, changed scope or changed state", async () => {
	const prior = await baseline();
	for (const next of [
		{ ...thread, conversation: [] },
		{ ...thread, conversation: [{ ...first, said: "changed" }] },
		{ ...thread, body: "changed" },
		{ ...thread, head: "abc" },
		{ ...thread, updatedAt: "2" },
	]) {
		let calls = 0;
		await evaluateThread(next, reader, "bob", prior, async (input) => {
			calls++;
			assert.deepEqual(JSON.parse(input), next);
			return answer;
		});
		assert.equal(calls, 1);
	}
	await evaluateThread(thread, reader, "other", prior, async (input) => {
		assert.deepEqual(JSON.parse(input), thread);
		return answer;
	});
});
it("does not accept a delta-only closure or missing context without full evidence", async () => {
	for (const turn of ["done", "unclear"] as const) {
		const calls: string[] = [];
		const result = await evaluateThread(
			{ ...thread, conversation: [first, second] },
			reader,
			"bob",
			await baseline(),
			async (input) => {
				calls.push(input);
				return calls.length === 1 ? { ...answer, turn } : answer;
			},
		);
		assert.equal(calls.length, 2);
		assert.equal(JSON.parse(calls[1] ?? "").body, thread.body);
		assert.deepEqual(result.brief, answer);
	}
});

it("ignores object property order but rejects duplicate GitHub comment links", async () => {
	const prior = await baseline();
	await evaluateThread(
		{ ...thread, conversation: [{ said: first.said, at: first.at, by: first.by }] },
		reader,
		"bob",
		prior,
		async () => assert.fail("property order is not an edit"),
	);
	const duplicate = { ...first, link: thread.url + "#issuecomment-3" };
	await assert.rejects(
		evaluateThread({ ...thread, conversation: [duplicate, duplicate] }, reader, "bob", prior, async () => answer),
		/Duplicate/,
	);
});
it("resolves a reply quoting earlier context by reading the full thread", async () => {
	const result = await evaluateThread(
		{ ...thread, conversation: [first, { ...second, said: "> earlier decision\nPlease revert." }] },
		reader,
		"bob",
		await baseline(),
		async (input) => {
			assert.equal(JSON.parse(input).body, thread.body);
			return answer;
		},
	);
	assert.equal(result.baseline.entries.length, 2);
});

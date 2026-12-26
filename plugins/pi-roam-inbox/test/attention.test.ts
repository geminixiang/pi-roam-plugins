import assert from "node:assert/strict";
import { it } from "node:test";
import { attentionFor } from "../brief/attention.ts";
import type { Verified } from "../brief/incremental.ts";
const thread: Verified = {
	author: "sam",
	title: "demo",
	url: "https://github.com/example/demo/pull/1",
	body: "Please check",
	conversation: [],
	history: [],
	assignees: [],
	waitingForReviewFrom: [],
	checkedAt: "1",
	updatedAt: "1",
	stateReason: null,
	state: "open",
	subIssues: null,
};
const brief = { turn: "unclear", todo: "", who: "", because: "" } as const;
const signal = { attention: "quiet", work: "unknown", evidence: "" };
it("quiet does not require declaring completion, and never hides known work", () => {
	assert.equal(attentionFor(thread, "ann", brief, signal, false), "quiet");
	assert.equal(attentionFor(thread, "ann", brief, signal, true), "track");
	for (const denied of [
		{ ...signal, evidence: "invented" },
		{ ...signal, work: "ongoing" },
		{ ...signal, attention: "act" },
	])
		assert.equal(attentionFor(thread, "ann", brief, denied, false), "investigate");
});
it("a ready review request takes priority, drafts and assignments need context", () => {
	const requested = { ...thread, waitingForReviewFrom: ["ANN"] };
	assert.equal(attentionFor({ ...requested, draft: false }, "ann", brief, signal, false), "act");
	assert.equal(attentionFor({ ...requested, draft: true }, "ann", brief, signal, false), "investigate");
	assert.equal(attentionFor({ ...thread, assignees: ["ann"] }, "ann", brief, signal, false), "investigate");
	assert.equal(attentionFor({ ...requested, draft: false, state: "merged" }, "ann", brief, signal, false), "quiet");
});

import assert from "node:assert/strict";
import { it } from "node:test";
import { verifiedThread } from "../brief/context.ts";
const url = "https://github.com/a/b/issues/1#issuecomment-123";
const issue = { updated_at: "2026-01-01", state: "open", comments: 0 };
it("reads reviews when an issues URL actually points to a PR", async () => {
	const result = await verifiedThread(url, async (key) => {
		if (key.endsWith("issues/1")) return [{ ...issue, pull_request: {} }];
		if (key.endsWith("pulls/1"))
			return [{ state: "open", merged: false, head: { sha: "latest" }, requested_reviewers: [{ login: "ann" }] }];
		if (key.includes("/reviews?")) return [{ state: "CHANGES_REQUESTED", body: "fix", user: { login: "bob" } }];
		if (key.includes("/timeline?")) return [{ event: "closed" }, { event: "reopened" }];
		return [];
	});
	assert.equal(result.url, "https://github.com/a/b/pull/1");
	assert.equal(result.head, "latest");
	assert.deepEqual(result.waitingForReviewFrom, ["ann"]);
	assert.equal(result.conversation[0]?.review, "CHANGES_REQUESTED");
	assert.deepEqual(
		result.history.map((x) => x.event),
		["closed", "reopened"],
	);
});
it("discards a stale read and repeats the discussion fetch", async () => {
	let n = 0;
	const result = await verifiedThread(url, async (key) => {
		if (key.endsWith("issues/1")) return [++n === 1 ? issue : { ...issue, updated_at: "2026-01-02", comments: 1 }];
		if (key.includes("comments?") && n > 1) return [{ body: "new reply" }];
		return [];
	});
	assert.equal(n, 4);
	assert.equal(result.conversation[0]?.said, "new reply");
});
it("does not guess from missing comments, invalid states or unsafe addresses", async () => {
	await assert.rejects(
		verifiedThread(url, async (key) => (key.endsWith("issues/1") ? [{ ...issue, comments: 1 }] : [])),
		/inconsistent/,
	);
	await assert.rejects(
		verifiedThread(url, async () => [{ ...issue, state: "unknown" }]),
		/Incomplete/,
	);
	await assert.rejects(
		verifiedThread("https://github.com/a/../issues/1", async () => assert.fail()),
		/Expected/,
	);
});

it("keeps epic progress separate from historical links without fetching child threads", async () => {
	const sub_issues_summary = { total: 74, completed: 34, percent_completed: 45 };
	const child = "https://github.com/a/b/issues/2";
	const thread = await verifiedThread(url, async (key) => {
		if (key.endsWith("issues/1")) return [{ ...issue, sub_issues_summary }];
		if (key.includes("/timeline?"))
			return [
				{ event: "sub_issue_added", sub_issue: { repository: { html_url: "https://github.com/a/b" }, number: 2 } },
			];
		if (key.includes("comments?")) return [];
		return assert.fail(key);
	});
	assert.deepEqual(thread.subIssues, sub_issues_summary);
	assert.equal(thread.history[0]?.reference, child);
});

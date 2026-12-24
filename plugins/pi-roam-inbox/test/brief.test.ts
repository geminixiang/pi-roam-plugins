import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { briefFrom } from "../brief/brief.ts";
import { readThread, threadPath } from "../brief/github-thread.ts";

const answer = (turn: string, who: string) =>
	`\`\`\`json\n${JSON.stringify({ turn, who, todo: "看結果", because: "他交了" })}\n\`\`\``;

describe("a model's answer", () => {
	it("is taken when it fits", () => {
		assert.equal(briefFrom(answer("me", "ann"), "ann")?.turn, "me");
		assert.equal(briefFrom(answer("others", "bob"), "ann")?.who, "bob");
	});
	it("is unclear when it contradicts itself", () => {
		assert.equal(briefFrom(answer("others", "ann"), "ann")?.turn, "unclear");
		assert.equal(briefFrom(answer("others", ""), "ann")?.turn, "unclear");
		assert.equal(briefFrom(answer("me", "bob"), "ann")?.turn, "unclear");
	});
	it("is refused when it is no brief", () => {
		for (const other of ["", "no", "{", '{"turn":"me"}', answer("merge it", "ann")])
			assert.equal(briefFrom(other, "ann"), undefined);
	});
});

describe("a GitHub thread", () => {
	const long = "字".repeat(60_000);
	const pages: Readonly<Record<string, readonly unknown[]>> = {
		"repos/a/b/issues/3": [
			{ title: "T", state: "closed", user: { login: "ann" }, assignees: [{ login: "bob" }], body: long },
		],
		"repos/a/b/issues/3/comments?per_page=100": [{ user: { login: "bob" }, created_at: "2026-01-03", body: long }],
		"repos/a/b/pulls/3": [
			{ merged: true, requested_reviewers: [{ login: "eve" }], requested_teams: [{ slug: "ops" }] },
		],
		"repos/a/b/pulls/3/reviews?per_page=100": [
			{ user: null, submitted_at: "2026-01-02", state: "APPROVED", body: "" },
		],
		"repos/a/b/pulls/3/comments?per_page=100": [],
	};
	it("comes whole and in order", async () => {
		const thread = await readThread(
			"https://github.com/a/b/pull/3",
			async (path) => pages[path] ?? assert.fail(path),
		);
		assert.equal(thread?.state, "merged");
		assert.equal(thread.body, long);
		assert.deepEqual(thread.waitingForReviewFrom, ["eve", "team ops"]);
		assert.deepEqual(
			thread.conversation.map(({ by }) => by),
			["ghost", "bob"],
		);
		assert.equal(thread.conversation[1]?.said, long);
	});
	it("is only an issue or a pull request on github.com", () => {
		assert.ok(threadPath("https://github.com/a/b/issues/3#issuecomment-1"));
		for (const url of [
			"",
			"https://github.com/a/b",
			"https://evil.example/a/b/issues/3",
			"https://github.com/a/b/issues/3x",
		])
			assert.equal(threadPath(url), undefined);
	});
});

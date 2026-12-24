import assert from "node:assert/strict";
import { it } from "node:test";
import { endOf, startOf } from "../../acp/long-text.ts";

it("leaves a text that fits as it is", () => {
	assert.equal(startOf("rm a", 100), "rm a");
	assert.equal(endOf("rm a", 100), "rm a");
});

it("says first how much of a longer text is missing", () => {
	const text = "a".repeat(400) + "b".repeat(100);
	for (const [shown, letter] of [
		[startOf(text, 200), "a"],
		[endOf(text, 200), "b"],
	] as const) {
		const [notice = "", kept = ""] = shown.split("\n");
		assert.ok(shown.length <= 200);
		assert.equal(Number(/\d+/.exec(notice)?.[0]), text.length - kept.length);
		assert.ok(kept.includes(letter));
	}
});

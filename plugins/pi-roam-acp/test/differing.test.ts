// The lines a change takes out and puts in.
import assert from "node:assert/strict";
import { it } from "node:test";
import { differing } from "../differing.ts";

it("leaves out what both share at the start and the end", () => {
	assert.deepEqual(differing({ before: "a\nb\nc", after: "a\nx\ny\nc" }), { removed: ["b"], added: ["x", "y"] });
	assert.deepEqual(differing({ before: "", after: "a" }), { removed: [], added: ["a"] });
	assert.deepEqual(differing({ before: "a\na", after: "a" }), { removed: ["a"], added: [] });
	assert.deepEqual(differing({ before: "a", after: "a" }), { removed: [], added: [] });
});

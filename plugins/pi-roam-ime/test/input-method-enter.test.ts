import assert from "node:assert/strict";
import { it } from "node:test";
import { picksWord } from "../input-method-enter.ts";

it("knows the Enter that picks a word from the one that sends", () => {
	assert.ok(picksWord({ key: "Enter", keyCode: 229, isComposing: false }));
	assert.ok(!picksWord({ key: "Enter", keyCode: 13, isComposing: false }));
	assert.ok(!picksWord({ key: "Enter", keyCode: 229, isComposing: true }));
	assert.ok(!picksWord({ key: "a", keyCode: 229, isComposing: false }));
});

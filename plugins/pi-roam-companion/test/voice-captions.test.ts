import assert from "node:assert/strict";
import { it } from "node:test";
import { transcript } from "../voice/captions.ts";

it("keeps the whole call across minimized intervals without waking the hidden captions view", () => {
	const call = transcript();
	let renders = 0;
	const close = call.subscribe(() => renders++);
	call.append("user", "test");
	const prior = call.snapshot();
	assert.equal(call.snapshot(), prior);
	close();
	call.append("user", " 1");
	call.append("assistant", "回覆");
	assert.equal(renders, 1);
	assert.deepEqual(prior, [{ speaker: "user", text: "test" }]);
	assert.deepEqual(call.snapshot(), [
		{ speaker: "user", text: "test 1" },
		{ speaker: "assistant", text: "回覆" },
	]);
	assert.deepEqual(transcript().snapshot(), []);
});

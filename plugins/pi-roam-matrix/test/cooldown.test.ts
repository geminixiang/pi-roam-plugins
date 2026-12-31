import test from "node:test";
import assert from "node:assert/strict";
import { delayMs, waitStatus, deadline } from "../cooldown.ts";
test("use Matrix retry delay without guessing when absent", () => {
	assert.equal(delayMs('{"retry_after_ms":2345}'), 2345);
	assert.equal(delayMs('{"retry_after_ms":2345}', "3"), 3000);
	assert.equal(delayMs("bad", "7"), 7000);
	assert.equal(delayMs("{}"), 0);
	assert.equal(deadline(waitStatus(12345)), 12345);
	assert.equal(deadline("other"), 0);
});

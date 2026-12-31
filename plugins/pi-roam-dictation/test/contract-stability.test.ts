import assert from "node:assert/strict";
import { it } from "node:test";
import { DictationKindV1 } from "../contract.ts";

it("keeps the released dictation contract for pages still on version 1", () => {
	const { version, fingerprint } = DictationKindV1.contract;
	assert.deepEqual({ version, fingerprint }, { version: 1, fingerprint: "2c25b2f096a713c7" });
});

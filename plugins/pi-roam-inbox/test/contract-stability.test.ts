import assert from "node:assert/strict";
import { it } from "node:test";
import { InboxKindV1 } from "../contract.ts";

it("keeps the released inbox contract, so an update never cuts off a running Pi", () => {
	const { version, fingerprint } = InboxKindV1.contract;
	assert.deepEqual({ version, fingerprint }, { version: 1, fingerprint: "83a351da99c1ff97" });
});

import assert from "node:assert/strict";
import { it } from "node:test";
import { InboxKindV1, InboxKindV2, InboxKindV3 } from "../contract.ts";

it("keeps the released inbox contract, so an update never cuts off a running Pi", () => {
	const { version, fingerprint } = InboxKindV1.contract;
	assert.deepEqual({ version, fingerprint }, { version: 1, fingerprint: "83a351da99c1ff97" });
});

it("keeps the released briefs and digest contracts for older clients", () => {
	assert.deepEqual(
		[InboxKindV2, InboxKindV3].map(({ contract: { version, fingerprint } }) => ({ version, fingerprint })),
		[
			{ version: 2, fingerprint: "0f8f9128f0892d8b" },
			{ version: 3, fingerprint: "520f3facf3ed613b" },
		],
	);
});

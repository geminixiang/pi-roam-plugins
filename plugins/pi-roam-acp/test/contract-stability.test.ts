import assert from "node:assert/strict";
import { it } from "node:test";
import { AcpSessionKind } from "../legacy/contract.ts";
import { CodingAgentKind, PermissionRequest } from "../provider/contract.ts";

const RELEASED = {
	"geminixiang.acp.agent": { version: 1, fingerprint: "1c1740d3c8ba8a18" },
	"geminixiang.acp.session": { version: 2, fingerprint: "f2a5754038c298bf" },
};

const HELP =
	"A running Pi loses its agents when a released contract changes. Keep it, or give it a new version with evolve.";

it("keeps the released contracts, so an update never cuts off a running Pi", () => {
	const now = Object.fromEntries(
		[CodingAgentKind, AcpSessionKind].map(({ contract: { name, version, fingerprint } }) => [
			name,
			{ version, fingerprint },
		]),
	);
	assert.deepEqual(now, RELEASED, HELP);
});

it("keeps the released permission request", () => {
	assert.deepEqual(
		[PermissionRequest.version, PermissionRequest.fingerprint],
		[1, "f5d8138f29ef35d4:fe8c9781b5657dac"],
		HELP,
	);
});

import assert from "node:assert/strict";
import { it } from "node:test";
import { AgentDirectoryV1 } from "../provider/directory.ts";
import { CustomAgentKind } from "../provider/custom.ts";
import { AcpUsageV1 } from "../provider/usage.ts";
import { AcpSessionV2 } from "../legacy/contract.ts";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { CodingAgentKind, PermissionRequest } from "../provider/contract.ts";

const AGENT_BY_MODEL_PROVIDER: Readonly<Record<number, string>> = { 1: "1c1740d3c8ba8a18", 2: "ad356eaa576ffe27" };

const RELEASED = {
	"geminixiang.acp.agent": { version: 1, fingerprint: AGENT_BY_MODEL_PROVIDER[ModelProvider.version] },
	"geminixiang.acp.session": { version: 2, fingerprint: "f2a5754038c298bf" },
};

const HELP =
	"A running Pi loses its agents when a released contract changes. Keep it, or give it a new version with evolve.";

it("keeps the released contracts, so an update never cuts off a running Pi", () => {
	const now = Object.fromEntries(
		[CodingAgentKind, AcpSessionV2].map(({ contract: { name, version, fingerprint } }) => [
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

it("keeps the usage snapshot contract for already open clients", () => {
	assert.deepEqual([AcpUsageV1.version, AcpUsageV1.fingerprint], [1, "b09ee059610f73c2"]);
});

it("keeps the local providers and directory contract released with the static picker", () => {
	assert.deepEqual([AgentDirectoryV1.version, AgentDirectoryV1.fingerprint], [1, "84660d8c007308db"], HELP);
	assert.deepEqual(
		[CustomAgentKind.contract.version, CustomAgentKind.contract.fingerprint],
		[1, "72babdfc9ab3347b"],
		HELP,
	);
});

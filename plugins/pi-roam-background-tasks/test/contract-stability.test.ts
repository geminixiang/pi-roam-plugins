import assert from "node:assert/strict";
import { it } from "node:test";
import { TaskPanelV1 } from "../contract.ts";

it("keeps the original background panel contract for existing pages", () => {
	assert.deepEqual([TaskPanelV1.version, TaskPanelV1.fingerprint], [1, "5f979c3f3f7f79b6"]);
});

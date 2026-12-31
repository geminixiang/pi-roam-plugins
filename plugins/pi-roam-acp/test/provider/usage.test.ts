import assert from "node:assert/strict";
import { it } from "node:test";
import { usageRows } from "../../provider/usage.ts";
const tokens = { input: 10, output: 5, cacheRead: 80, cacheWrite: 10 };
const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
const recorded = { ...tokens, cost, totalTokens: 900 };
it("reports ACP ledger counters without adding unrelated models, tool costs or context occupancy", () => {
	const paid = { ...recorded, cost: { ...cost, total: 0.5 } };
	const rows = usageRows({
		models: { "compatible/b": paid, "acp/b": paid, "acp/a/b": recorded },
		tools: { "acp/b": paid },
	});
	assert.deepEqual(rows, [
		{ model: "a/b", ...tokens, usd: 0 },
		{ model: "b", ...tokens, usd: 0.5 },
	]);
});
it("keeps a cost-only record separate from an empty ACP ledger", () => {
	assert.deepEqual(usageRows({ models: {}, tools: {} }), []);
	const onlyCost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	assert.deepEqual(
		usageRows({
			models: { "acp/c": { ...onlyCost, totalTokens: 300, cost: { ...cost, total: 0.00002 } } },
			tools: {},
		}),
		[{ model: "c", ...onlyCost, usd: 0.00002 }],
	);
});

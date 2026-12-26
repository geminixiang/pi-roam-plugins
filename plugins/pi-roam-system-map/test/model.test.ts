import { it } from "node:test";
import assert from "node:assert/strict";
import { validate, change, replace, starter } from "../model.ts";
import { curve, layout, spark } from "../layout.ts";
const example = {
	...starter,
	nodes: [...starter.nodes, { id: "worker", name: "Worker", status: "warning" as const }],
	edges: [...starter.edges, { from: "api", to: "worker" }],
};
const base = { spec: example, revision: 1, updated: 0 };
it("validates the graph before storing it", () => {
	assert.deepEqual(validate(example), example);
	for (const spec of [
		{ ...starter, nodes: [] },
		{ ...starter, focus: "absent" },
		{ ...starter, nodes: [...starter.nodes, ...starter.nodes] },
		{ ...starter, edges: [{ from: "api", to: "other" }] },
		{ ...starter, paths: [{ name: "missing", via: ["db", "api"] }] },
		{ ...starter, nodes: [{ id: "a", name: "invalid", status: "???" }] },
	])
		assert.throws(() => validate(spec));
});
it("updates atomically and rejects stale edits", () => {
	const next = change(base, {
		revision: 1,
		updates: [{ node: "worker", value: 0, status: "healthy", note: "ok" }],
		focus: "worker",
	});
	assert.equal(next.nodes.at(-1)?.values?.at(-1), 0);
	assert.equal(next.focus, "worker");
	assert.equal(example.nodes.at(-1)?.status, "warning");
	assert.throws(() => replace(base, 2, next, 10));
	assert.equal(replace(base, 1, next, 10).revision, 2);
	for (const node of ["bad", "api"])
		assert.throws(() => change(base, { revision: 1, updates: [{ node: "api", value: 0 }, { node }] }));
});
it("keeps a 120 point rolling window and draws finite coordinates for cycles and flat series", () => {
	let spec = starter;
	for (let i = 0; i < 150; i++) spec = change({ ...base, spec }, { revision: 1, updates: [{ node: "db", value: i }] });
	assert.equal(spec.nodes[1]?.values?.length, 120);
	assert.equal(spec.nodes[1]?.values?.[0], 30);
	const { points } = layout({ ...spec, edges: [...spec.edges, { from: "db", to: "api" }] });
	assert.equal(points.size, 2);
	for (const a of points.values()) for (const b of points.values()) assert.doesNotMatch(curve(a, b), /NaN|Infinity/);
	assert.doesNotMatch(spark([0, 0]), /NaN|Infinity/);
});
it("keeps every node in the exported drawing on wide and narrow screens", () => {
	for (const vertical of [true, false])
		for (const spec of [starter, example]) {
			const { points, width, height } = layout(spec, vertical);
			assert.equal(points.size, spec.nodes.length);
			for (const point of points.values()) {
				assert.ok(point.x >= 0 && point.x + 194 <= width);
				assert.ok(point.y >= 0 && point.y + 100 <= height);
			}
		}
});

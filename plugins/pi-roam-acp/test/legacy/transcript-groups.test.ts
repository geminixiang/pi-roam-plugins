import assert from "node:assert/strict";
import { it } from "node:test";
import { epochNow } from "@earendil-works/pi-roam/v1";
import type { Item } from "../../contract.ts";
import { callsOf, rowsOf } from "../../legacy/ui/transcript-groups.ts";
import { hitRate } from "../../acp/usage.ts";

const item = (seq: number, kind: Item["kind"], tool?: Item["tool"]): Item => ({
	seq,
	kind,
	text: "",
	title: "",
	status: "done",
	changes: [],
	at: epochNow(),
	...(tool === undefined ? {} : { tool }),
});

it("puts the steps between two texts into one run", () => {
	const rows = rowsOf([
		item(0, "user"),
		item(1, "thought"),
		item(2, "tool", "run"),
		item(3, "agent"),
		item(4, "tool", "edit"),
	]);
	assert.deepEqual(
		rows.map((row) => (row.kind === "run" ? row.steps.map(({ seq }) => seq) : row.item.seq)),
		[0, [1, 2], 3, [4]],
	);
});

it("counts calls by kind, one stored before kinds were as other", () => {
	assert.deepEqual(callsOf([item(0, "tool", "run"), item(1, "tool"), item(2, "thought"), item(3, "tool", "run")]), [
		["run", 2],
		["other", 1],
	]);
});

it("has no hit rate before a prompt", () => {
	assert.equal(hitRate({ input: 0, read: 0, written: 0, output: 0 }), undefined);
	assert.equal(hitRate({ input: 1, read: 3, written: 0, output: 9 }), 0.75);
});

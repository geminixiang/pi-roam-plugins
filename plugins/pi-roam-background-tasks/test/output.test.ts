import assert from "node:assert/strict";
import { it } from "node:test";
import { TaskLog, tail } from "../output.ts";
it("counts earlier bytes for a gap and a requested tail", () => {
	const log = new TaskLog();
	log.append(Buffer.from("一\n二\n三\n"), 9);
	assert.equal(tail(log.snapshot(), 2), "[13 earlier bytes omitted]\n二\n三\n");
});
it("joins split characters and reports overflow without half a character", () => {
	const log = new TaskLog();
	const bytes = Buffer.from("台灣".repeat(12000));
	log.append(bytes.subarray(0, 4), 0);
	log.append(bytes.subarray(4), 4);
	const snap = log.snapshot();
	assert.equal(snap.skipped, 6465);
	assert.equal(snap.output, bytes.subarray(6465).toString());
});

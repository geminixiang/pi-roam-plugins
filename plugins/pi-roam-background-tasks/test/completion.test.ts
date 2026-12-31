import assert from "node:assert/strict";
import { it } from "node:test";
import { completion, Completion } from "../completion.ts";

const job = { id: "internal-id", label: "驗證手機版對話", startedAt: 0, status: "succeeded", exitCode: 0 };
it("separates the human task summary from the agent wake-up and keeps the original delivery key", () => {
	for (const [status, exitCode] of [
		["succeeded", 0],
		["failed", 7],
		["timed-out", null],
		["lost", null],
	] as const) {
		const task = { ...job, status, exitCode, output: "private output" };
		const result = completion(task);
		assert.deepEqual(result.entry, { kind: Completion.kind, data: { label: job.label, status } });
		assert.equal(result.requestId, "background:internal-id:exit");
		assert.equal(
			result.text,
			`Background task internal-id: ${status}${exitCode === null ? "" : `, exit ${exitCode}`}.`,
		);
	}
});
it("leaves the generic task name for the reader’s language", () => {
	for (const label of ["Bash", "   "]) assert.equal(completion({ ...job, label }).entry.data.label, "");
});

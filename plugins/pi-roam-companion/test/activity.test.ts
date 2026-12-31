import assert from "node:assert/strict";
import { it } from "node:test";
import { epochOf } from "@earendil-works/pi-roam/v1";
import type { RunState } from "@earendil-works/pi-roam/v1/sessions";
import { activity, type Cues } from "../activity.ts";
const quiet: Cues = {
	typing: false,
	listening: false,
	transcribing: false,
	waiting: false,
	replying: false,
	background: false,
};
const idle = { kind: "idle" } as const;
function busy(step: NonNullable<Extract<RunState, { kind: "busy" }>["work"]>["step"]): RunState {
	return { kind: "busy", work: { step, startedAt: epochOf(1), rounds: 0 } };
}
it("uses every native busy step and never calls a generic code block a search", () => {
	for (const kind of ["thinking", "working", "compacting"] as const)
		assert.equal(activity(busy({ kind }), "working", quiet), kind);
	assert.equal(activity({ kind: "busy" }, "working", quiet), "working");
	for (const [name, status] of [
		["codemode", "tools"],
		["bash", "bash"],
		["read", "reading"],
		["edit", "writing"],
		["write", "writing"],
		["pi__things__workspace__ask", "waiting"],
		["geminixiang__websearch__tools__search", "searching"],
	])
		assert.equal(activity(busy({ kind: "tools", names: [name] }), "working", quiet), status);
});
it("keeps input, streaming, and requests scoped to the right phase", () => {
	const generating = busy({ kind: "thinking" });
	assert.equal(activity(generating, "working", { ...quiet, replying: true }), "replying");
	assert.equal(activity(idle, "idle", { ...quiet, replying: true }), "sleep");
	assert.equal(activity(generating, "working", { ...quiet, waiting: true, replying: true }), "waiting");
	for (const key of ["typing", "listening", "transcribing", "background"] as const)
		assert.equal(activity(idle, "idle", { ...quiet, [key]: true }), key);
});
it("preserves stop, failure, unread, background and sleep as separate signals", () => {
	assert.equal(activity({ kind: "stopped" }, "idle", quiet), "stopped");
	assert.equal(activity({ kind: "failed", reason: "error" }, "idle", quiet), "failed");
	const away = quiet;
	assert.equal(activity(idle, "idle", away), "sleep");
	assert.equal(activity(idle, "unread", away), "unread");
	assert.equal(activity(idle, "working", away), "background");
	assert.equal(activity(undefined, "working", away), "working");
});

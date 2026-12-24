// An agent at work, against a stand-in (`fake-agent.mjs`).
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { epochNow } from "@earendil-works/pi-roam/v1";
import { AgentRun, type RunHost } from "../agent-run.ts";
import type { Item, Live } from "../contract.ts";

const FAKE = fileURLToPath(new URL("fake-agent.mjs", import.meta.url));
let run: AgentRun;
afterEach(() => run.close());

function start(host: Partial<RunHost> = {}) {
	const kept: Item[] = [];
	const watching = new Set<() => void>();
	const starts: string[] = [];
	run = new AgentRun({
		program: async () => ({ file: process.execPath, args: [FAKE], env: {} }),
		folder: tmpdir(),
		resume: undefined,
		nextSeq: 0,
		now: epochNow,
		changed: () => watching.forEach((look) => look()),
		finished: async (items) => void kept.push(...items),
		started: (id) => starts.push(id),
		...host,
	});
	const until = (holds: (live: Live) => boolean) =>
		new Promise<void>((resolve) => {
			const look = () => {
				if (!holds(run.live)) return;
				watching.delete(look);
				resolve();
			};
			watching.add(look);
			look();
		});
	return { kept, starts, until };
}
const rested = (live: Live) => live.state === "resting" && live.items.length === 0;

it("streams an answer as one row and keeps it once finished", async () => {
	const { kept, starts, until } = start();
	await run.send("hi");
	await until((live) => live.state === "working");
	await until(rested);
	assert.deepEqual(
		kept.map(({ seq, kind, text }) => [seq, kind, text]),
		[
			[0, "user", "hi"],
			[1, "agent", "Hello from the agent"],
		],
	);
	assert.deepEqual(starts, ["s1"]);
});

it("waits for an answer before an edit, and shows what changed", async () => {
	const { kept, until } = start();
	await run.send("edit");
	await until((live) => live.asks.length === 1);
	assert.equal(run.live.state, "asking");
	assert.deepEqual(
		run.live.asks[0]?.answers.map(({ name, allows }) => [name, allows]),
		[
			["Yes", true],
			["No", false],
		],
	);
	assert.throws(() => run.answer(run.live.asks[0].id, "nonsense"));
	run.answer(run.live.asks[0].id, "yes");
	await until(rested);
	assert.deepEqual(kept[1]?.changes, [{ path: "a.txt", before: "x", after: "y" }]);
	assert.equal(kept[1]?.status, "done");
});

it("stops, also while it asks", async () => {
	const { kept, until } = start();
	await run.send("edit");
	await until((live) => live.asks.length === 1);
	await run.stop();
	await until(rested);
	assert.equal(kept[1]?.status, "failed");
	await run.send("slow");
	await until((live) => live.state === "working");
	await run.stop();
	await until(rested);
	assert.ok(!kept.some(({ text }) => text === "Hello from the agent"));
});

it("refuses a second message while it works", async () => {
	const { until } = start();
	await run.send("slow");
	await assert.rejects(run.send("again"), /still working/);
	await until(rested);
});

it("says when the agent dies, and starts it again where it was", async () => {
	const { kept, starts, until } = start();
	await run.send("die");
	await until(rested);
	assert.equal(kept.at(-1)?.kind, "error");
	await run.send("hi");
	await until(rested);
	assert.equal(kept.at(-1)?.text, "Hello from the agent");
	assert.deepEqual(starts, ["s1"]); // resumed, not a new one
	assert.equal(run.live.options[0]?.value, "b");
});

it("lets an idle agent go and wakes it for its options", async () => {
	const { until } = start({ idleMs: 30 });
	await run.wake();
	assert.equal(run.live.options[0]?.value, "a");
	await new Promise((resolve) => setTimeout(resolve, 120));
	await run.setOption("model", "b");
	assert.equal(run.live.options[0]?.value, "b");
	await until(rested);
});

it("says when the program is not there", async () => {
	const { kept, until } = start({ program: async () => ({ file: "/nonexistent/agent", args: [], env: {} }) });
	await run.send("hi");
	await until(rested);
	assert.match(kept.at(-1)!.text, /ENOENT/);
});

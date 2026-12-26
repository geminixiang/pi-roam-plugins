import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { epochNow } from "@earendil-works/pi-roam/v1";
import { AgentRun, type RunHost } from "../../legacy/agent-run.ts";
import { type Item, type Live, NO_USAGE } from "../../contract.ts";

const FAKE = fileURLToPath(new URL("../fixtures/fake-agent.ts", import.meta.url));
let run: AgentRun;
afterEach(() => run.close());

function start(host: Partial<RunHost> = {}) {
	const kept: Item[] = [];
	const watching = new Set<() => void>();
	const starts: string[] = [];
	run = new AgentRun({
		agent: "antigravity",
		program: async () => ({ file: process.execPath, args: [FAKE], env: {} }),
		folder: tmpdir(),
		resume: undefined,
		nextSeq: 0,
		usage: NO_USAGE,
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
	assert.match(run.live.error, /outcome unknown.*Session: s1.*connection closed/i);
	assert.equal(kept.at(-1)?.kind, "error");
	await run.send("hi");
	await until(rested);
	assert.equal(kept.at(-1)?.text, "Hello from the agent");
	assert.deepEqual(starts, ["s1"]);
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

it("counts what each turn used, and a price that starts anew after the agent does", async () => {
	const { until } = start({ usage: { ...NO_USAGE, cost: 2 } });
	await run.send("spend 0.5");
	await until(rested);
	const { used, size, last, total, cost, lastCost } = run.live.usage;
	assert.deepEqual([used, size, cost, lastCost], [900, 1000, 2.5, 0.5]);
	assert.deepEqual(last, { input: 10, read: 80, written: 10, output: 5 });
	assert.deepEqual(total, last);
	await run.send("spend 0.75");
	await until(rested);
	assert.deepEqual([run.live.usage.cost, run.live.usage.lastCost], [2.75, 0.25]);
	assert.equal(run.live.usage.total.read, 160);
});

it("goes on from a price that counts the earlier turns", async () => {
	const { until } = start({ usage: { ...NO_USAGE, cost: 2 } });
	await run.send("spend 2.25");
	await until(rested);
	assert.deepEqual([run.live.usage.cost, run.live.usage.lastCost], [2.25, 0.25]);
});

it("grants a delegated YOLO turn without carrying the choice into a manual turn", async () => {
	const { kept, until } = start();
	await run.send("edit", undefined, "allow-all");
	await until((live) => rested(live) || live.state === "asking");
	assert.equal(run.live.state, "resting");
	assert.equal(kept[1]?.status, "done");
	await run.send("edit");
	await until((live) => live.state === "asking" || rested(live));
	assert.equal(run.live.state, "asking");
	await run.stop();
	await until(rested);
});

it("never starts a YOLO prompt stopped during startup", async () => {
	const { kept, until } = start();
	await run.send("edit", undefined, "allow-all");
	await run.stop();
	await until((live) => rested(live) || live.state === "asking");
	assert.equal(run.live.state, "resting");
	assert.equal(
		kept.some((item) => item.kind === "tool"),
		false,
	);
});

function restoring(mode: string) {
	const file = fileURLToPath(new URL("../fixtures/restore-agent.ts", import.meta.url));
	return start({ resume: "saved", program: async () => ({ file: process.execPath, args: [file, mode], env: {} }) });
}

for (const mode of ["load", "both"])
	it(`restores with ${mode} capabilities without saving replayed output`, async () => {
		const { kept, starts, until } = restoring(mode);
		await run.send("again");
		await until(rested);
		assert.deepEqual(
			kept.map((item) => item.text),
			["again", "live:saved"],
		);
		assert.deepEqual(starts, []);
	});

for (const mode of ["resume", "none"])
	it(`does not discard history when restore fails with ${mode} capabilities`, async () => {
		const { starts, until, kept } = restoring(mode);
		await run.send("again");
		await until(rested);
		assert.equal(kept.at(-1)?.kind, "error");
		assert.match(run.live.error, /Could not restore ACP session saved/);
		await assert.rejects(run.wake(), /Could not restore ACP session saved/);
		assert.deepEqual(starts, []);
	});

for (const reason of ["refusal", "max_tokens", "max_turn_requests", "cancelled"])
	it(`marks ${reason} incomplete and preserves partial output and usage`, async () => {
		const { kept, until } = start();
		await run.send(reason);
		await until(rested);
		assert.ok(run.live.error.includes(reason));
		assert.equal(run.live.usage.last?.output, 1);
		assert.equal(kept[1]?.text, "Partial.");
		assert.equal(kept[1]?.status, "failed");
		assert.equal(kept.at(-1)?.kind, "error");
		assert.equal(kept.at(-1)?.text, run.live.error);
	});

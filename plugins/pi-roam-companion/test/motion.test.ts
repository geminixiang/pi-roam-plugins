import assert from "node:assert/strict";
import { it } from "node:test";
import { createEngine } from "@meowsora/bloub-core";
import { avatars } from "../contract.ts";
import { personalities, pose, signals } from "../motion.ts";

it("keeps both eyes on the original drawing during every greeting", () => {
	for (const kind of avatars) {
		const { tempo, gesture } = personalities[kind];
		const engine = createEngine({ state: "idle" });
		engine.play(gesture, 0);
		const poses = new Set<string>();
		for (let tick = 0; tick < 40; tick++) {
			const frame = pose(engine.sample((tempo * tick) / 30, 74), 1);
			assert.equal(frame.eyes.length, 2);
			assert.match(frame.eyes[0], /translate\(-21 -36\)$/);
			assert.match(frame.eyes[1], /translate\(-43 -36\)$/);
			assert.doesNotMatch(JSON.stringify(frame), /NaN|Infinity|undefined/);
			poses.add(frame.body);
		}
		assert.ok(poses.size > 1);
	}
});

it("gives every companion a distinct greeting at sidebar size", () => {
	const greetings = avatars.map((kind) => {
		const { gesture, tempo } = personalities[kind];
		const engine = createEngine({ state: "idle" });
		engine.play(gesture, 0);
		return JSON.stringify([0.08, 0.16, 0.32, 0.64].map((time) => pose(engine.sample(time * tempo, 32), 0.48)));
	});
	assert.equal(new Set(greetings).size, avatars.length);
});

it("softens working poses in the sidebar without removing blinks", () => {
	const engine = createEngine({ state: "work" });
	const frame = engine.sample(0.2, 32);
	const full = pose(frame, 1),
		small = pose(frame, 0.48);
	assert.notEqual(small.body, full.body);
	assert.equal(small.eyes.length, 2);
	assert.notEqual(full.eyes[0], small.eyes[0]);
});

it("uses distinct movement for each session status without text", () => {
	const samples = Object.values(signals).map((signal) => {
		const engine = createEngine({ state: signal.state });
		if ("action" in signal) engine.play(signal.action, 0);
		return JSON.stringify([0.1, 0.25, 0.5, 0.8].map((t) => pose(engine.sample(t, 44), 1)));
	});
	assert.equal(new Set(samples).size, samples.length);
});

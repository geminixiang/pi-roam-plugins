import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pcm16, RATE, resampled, Sentences } from "../listen/sentences.ts";
import { contextFor } from "../recognize/whisper.ts";
import { between, written } from "../listen/words.ts";

const tone = (seconds: number, volume: number) =>
	Float32Array.from({ length: Math.round(seconds * RATE) }, (_, at) => volume * Math.sin(at / 5));

function heard(...parts: readonly Float32Array[]): number[] {
	const lengths: number[] = [];
	const sentences = new Sentences(({ samples }) => lengths.push(samples.length / RATE));
	for (const part of parts) for (let at = 0; at < part.length; at += 1_365) sentences.push(part.slice(at, at + 1_365));
	sentences.finish();
	return lengths;
}

describe("sentences", () => {
	it("end at a pause, with a little before the first word", () => {
		const lengths = heard(tone(1, 0.001), tone(2, 0.2), tone(1.2, 0.001), tone(1, 0.2), tone(1.2, 0.001));
		assert.equal(lengths.length, 2);
		assert.ok((lengths[0] ?? 0) > 2.2 && (lengths[0] ?? 0) < 3.4);
	});
	it("go on over a short breath", () => {
		assert.equal(heard(tone(1, 0.2), tone(0.4, 0.001), tone(1, 0.2), tone(1, 0.001)).length, 1);
	});
	it("are not made of silence, a steady hum or a click", () => {
		assert.deepEqual(heard(tone(5, 0)), []);
		assert.deepEqual(heard(tone(5, 0.004)), []);
		assert.deepEqual(heard(tone(1, 0.001), tone(0.12, 0.5), tone(2, 0.001)), []);
	});
	it("keep the last one when stopped in the middle", () => {
		assert.equal(heard(tone(1.5, 0.2)).length, 1);
	});
	it("lose nothing of a very long one", () => {
		const total = heard(tone(60, 0.2)).reduce((sum, length) => sum + length, 0);
		assert.ok(total > 59.9);
	});
});

it("shows a sentence while it is spoken, and knows once nothing was added to it", () => {
	const ended: string[] = [];
	const sentences = new Sentences(({ voice }) => ended.push(voice));
	assert.equal(sentences.soFar(), undefined);
	sentences.push(tone(1, 0.2));
	const early = sentences.soFar();
	sentences.push(tone(1, 0.2));
	sentences.push(tone(0.4, 0.001));
	const resting = sentences.soFar();
	assert.notEqual(early?.voice, resting?.voice);
	assert.deepEqual([early?.resting, resting?.resting], [false, true]);
	sentences.push(tone(0.6, 0.001));
	assert.deepEqual(ended, [resting?.voice]);
	assert.equal(sentences.soFar(), undefined);
});

it("reads only as much as was said, but a very short word with full care", () => {
	assert.equal(contextFor(1), 1_500);
	assert.equal(contextFor(5), 400);
	assert.equal(contextFor(60), 1_500);
});

it("resamples to what the recognizer takes", () => {
	assert.equal(resampled(new Float32Array(48_000), 48_000).length, RATE);
	assert.deepEqual([...pcm16(Float32Array.of(0, 1, -2))], [0, 0, 255, 127, 1, 128]);
});

it("puts commas between Chinese parts only", () => {
	assert.equal(written(" 先把 inbox 做完 然後再處理 \n"), "先把 inbox 做完，然後再處理");
	assert.equal(written("open the pull request"), "open the pull request");
	assert.equal(written("好。 再見"), "好。 再見");
	assert.equal(written("做完,然後 a, b"), "做完，然後 a, b");
	assert.equal(written("  "), "");
	assert.equal(between("做完", "然後"), "，");
	assert.equal(between("做完 test", "再 push"), " ");
	assert.equal(between("", "再"), "");
});

export const RATE = 16_000;

const FRAME = 320;
const START_FRAMES = 5;
const PAUSE_FRAMES = 40;
const REST_FRAMES = 12;
const BEFORE_FRAMES = 20;
const LONGEST_FRAMES = 1_400;
const LOUDER_THAN_NOISE = 3;
const QUIETEST_SPEECH = 0.006;
const FEWEST_LOUD_FRAMES = 10;

export type Heard = { readonly speaking: boolean; readonly level: number };
export type Sentence = { readonly samples: Float32Array; readonly voice: string; readonly resting: boolean };

export class Sentences {
	readonly #onSentence: (sentence: Sentence) => void;
	#left = new Float32Array(0);
	#frames: Float32Array[] = [];
	#noise = 0.002;
	#loud = 0;
	#loudInSentence = 0;
	#quiet = 0;
	#speaking = false;
	#number = 0;

	constructor(onSentence: (sentence: Sentence) => void) {
		this.#onSentence = onSentence;
	}

	push(samples: Float32Array): Heard {
		const all = joined([this.#left, samples]);
		let level = 0;
		let at = 0;
		for (; at + FRAME <= all.length; at += FRAME) level = Math.max(level, this.#frame(all.slice(at, at + FRAME)));
		this.#left = all.slice(at);
		return { speaking: this.#speaking, level };
	}

	soFar(): Sentence | undefined {
		if (!this.#speaking || this.#loudInSentence < FEWEST_LOUD_FRAMES) return undefined;
		return this.#sentence();
	}

	finish(): void {
		if (this.#speaking) this.#end();
		this.#frames = [];
		this.#left = new Float32Array(0);
	}

	#frame(frame: Float32Array): number {
		const level = loudness(frame);
		const loud = level > Math.max(QUIETEST_SPEECH, this.#noise * LOUDER_THAN_NOISE);
		if (!loud) this.#noise = this.#noise * 0.95 + level * 0.05;
		this.#frames.push(frame);
		this.#loud = loud ? this.#loud + 1 : 0;
		this.#quiet = loud ? 0 : this.#quiet + 1;
		if (this.#speaking) {
			if (loud) this.#loudInSentence++;
			if (this.#quiet >= PAUSE_FRAMES || this.#frames.length >= LONGEST_FRAMES) this.#end();
		} else if (this.#loud >= START_FRAMES) {
			this.#speaking = true;
			this.#loudInSentence = this.#loud;
		} else if (this.#frames.length > BEFORE_FRAMES) this.#frames.shift();
		return level;
	}

	#sentence(): Sentence {
		return {
			samples: joined(this.#frames),
			voice: `${this.#number}:${this.#loudInSentence}`,
			resting: this.#quiet >= REST_FRAMES,
		};
	}

	#end(): void {
		const sentence = this.#sentence();
		this.#frames = [];
		this.#speaking = false;
		this.#quiet = 0;
		if (this.#loudInSentence >= FEWEST_LOUD_FRAMES) this.#onSentence(sentence);
		this.#loudInSentence = 0;
		this.#number++;
	}
}

export function resampled(samples: Float32Array, from: number): Float32Array {
	if (from === RATE) return samples.slice();
	const step = from / RATE;
	const out = new Float32Array(Math.floor(samples.length / step));
	for (let at = 0; at < out.length; at++) {
		const start = Math.floor(at * step);
		const end = Math.max(start + 1, Math.floor((at + 1) * step));
		let sum = 0;
		for (let index = start; index < end; index++) sum += samples[index] ?? 0;
		out[at] = sum / (end - start);
	}
	return out;
}

export function pcm16(samples: Float32Array): Uint8Array {
	const view = new DataView(new ArrayBuffer(samples.length * 2));
	samples.forEach((sample, at) => view.setInt16(at * 2, Math.max(-1, Math.min(1, sample)) * 32_767, true));
	return new Uint8Array(view.buffer);
}

function loudness(frame: Float32Array): number {
	let sum = 0;
	for (const sample of frame) sum += sample * sample;
	return Math.sqrt(sum / frame.length);
}

function joined(parts: readonly Float32Array[]): Float32Array {
	const all = new Float32Array(parts.reduce((length, part) => length + part.length, 0));
	let at = 0;
	for (const part of parts) {
		all.set(part, at);
		at += part.length;
	}
	return all;
}

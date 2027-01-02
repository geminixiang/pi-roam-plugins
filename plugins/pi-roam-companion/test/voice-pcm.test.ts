import assert from "node:assert/strict";
import { it } from "node:test";
import { runInNewContext } from "node:vm";
import { pcm, pcmPath, pcmSource } from "../voice/pcm.ts";
import type { Call } from "../voice/types.ts";

for (const sampleRate of [44100, 48000])
	for (const rate of [16000, 24000]) {
		it(`keeps PCM16LE sample phase from ${sampleRate} to ${rate} Hz across render quanta and 20 ms packets`, () => {
			const packets: Buffer[] = [];
			const Processor = runInNewContext(new TextDecoder().decode(pcmSource), {
				sampleRate,
				AudioWorkletProcessor: class {
					port = { postMessage: (data: ArrayBuffer) => packets.push(Buffer.from(data.slice(0))) };
				},
				registerProcessor: (name: string, processor: unknown) => {
					assert.equal(name, "companion-pcm");
					return processor;
				},
			});
			const capture = new Processor({ processorOptions: { rate } });
			const samples = Float32Array.from({ length: sampleRate / 25 }, (_, i) => i / 1024 - 1);
			samples[3] = 1;
			samples[2] = 1;
			for (let i = 0; i < samples.length; i += 128) capture.process([[samples.subarray(i, i + 128)]]);
			assert.deepEqual(
				packets.map((p) => p.length),
				[rate / 25, rate / 25],
			);
			const bytes = Buffer.concat(packets);
			for (let i = 0; i < bytes.length / 2; i++)
				assert.equal(
					bytes.readInt16LE(i * 2),
					Math.min(32767, samples[Math.floor((i * sampleRate) / rate)] * 32768),
				);
		});
	}

it("queues audio on the playback clock, interrupts without closing the mic, and releases on abort", async (t) => {
	const controller = new AbortController();
	const stop = t.mock.fn();
	const stream = { getTracks: () => [{ stop }] };
	const call = { stream, signal: controller.signal } as unknown as Call;
	const started: number[] = [];
	const stopped = t.mock.fn();
	const closed = t.mock.fn();
	const port = Object.assign(new EventTarget(), { start: t.mock.fn(), close: t.mock.fn() });
	const samples: Float32Array[] = [];
	class Context {
		currentTime = 2;
		audioWorklet = { addModule: async (path: string) => assert.equal(path, pcmPath) };
		resume = async () => {};
		close = closed;
		createMediaStreamSource(input: MediaStream) {
			assert.equal(input, stream);
			return { disconnect() {}, connect: (node: AudioNode) => node };
		}
		createBiquadFilter() {
			return { frequency: {}, Q: {}, connect() {} };
		}
		createBuffer(_: number, length: number, rate: number) {
			assert.equal(rate, 24000);
			const data = new Float32Array(length);
			samples.push(data);
			return { duration: length / rate, getChannelData: () => data };
		}
		createBufferSource() {
			return {
				addEventListener() {},
				connect() {},
				disconnect() {},
				start: (at: number) => started.push(at),
				stop: stopped,
			};
		}
	}
	const globals = {
		AudioContext: Context,
		AudioWorkletNode: class extends EventTarget {
			port = port;
			disconnect() {}
		},
	};
	for (const [key, value] of Object.entries(globals)) {
		const original = Object.getOwnPropertyDescriptor(globalThis, key);
		Object.defineProperty(globalThis, key, { value, configurable: true });
		t.after(() => {
			if (original) Object.defineProperty(globalThis, key, original);
			else Reflect.deleteProperty(globalThis, key);
		});
	}
	const chunks: string[] = [];
	const player = await pcm(call, 16000, 24000, (value) => chunks.push(value));
	const frame = new MessageEvent("message", { data: new Uint8Array([0, 128]).buffer });
	port.dispatchEvent(frame);
	assert.deepEqual(chunks, ["AIA="]);
	player.play("AA==");
	player.play("gP9/");
	player.play("AEA=");
	assert.deepEqual([...samples[0]], [-1, 32767 / 32768]);
	assert.equal(samples[1][0], 0.5);
	player.clear();
	assert.equal(stopped.mock.callCount(), 2);
	player.play("AAA=");
	assert.deepEqual(started, [2, 2 + 2 / 24000, 2]);
	controller.abort();
	player.play("AAA=");
	assert.equal(started.length, 3);
	assert.equal(stopped.mock.callCount(), 3);
	assert.equal(stop.mock.callCount(), 0);
	assert.equal(closed.mock.callCount(), 1);
	assert.equal(port.close.mock.callCount(), 1);
	port.dispatchEvent(frame);
	assert.deepEqual(chunks, ["AIA="]);
	await assert.rejects(
		pcm(call, 16000, 24000, () => {}),
		{ name: "AbortError" },
	);
});

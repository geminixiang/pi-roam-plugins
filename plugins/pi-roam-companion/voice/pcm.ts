import { StartupError } from "./startup.ts";
import type { Call } from "./types.ts";

export const pcmPath = "/companion/pcm-v1.js";
export const pcmSource = new TextEncoder().encode(`
registerProcessor("companion-pcm", class extends AudioWorkletProcessor {
	constructor({ processorOptions: { rate } }) {
		super();
		this.rate = rate;
		this.phase = 0;
		this.frame = new DataView(new ArrayBuffer(rate / 50 * 2));
		this.offset = 0;
	}
	process(inputs) {
		const channel = inputs[0][0];
		if (!channel) return true;
		let i = this.phase;
		const end = channel.length * this.rate;
		for (; i < end; i += sampleRate) {
			const sample = Math.round(channel[Math.floor(i / this.rate)] * 32768);
			this.frame.setInt16(this.offset, Math.max(-32768, Math.min(32767, sample)), true);
			this.offset += 2;
			if (this.offset === this.frame.byteLength) {
				this.port.postMessage(this.frame.buffer);
				this.offset = 0;
			}
		}
		this.phase = i - end;
		return true;
	}
});`);

export async function pcm(call: Call, inputRate: number, outputRate: number, onChunk: (base64: string) => void) {
	const { signal } = call;
	signal.throwIfAborted();
	if (inputRate !== 16000 && inputRate !== 24000) throw new RangeError("Unsupported PCM input rate");
	let context: AudioContext;
	try {
		context = new AudioContext({ latencyHint: "interactive" });
	} catch (error) {
		throw new StartupError("audioDevice", error);
	}
	const playing = new Set<AudioBufferSourceNode>();
	let next = 0;
	let lowByte = "";
	let capture: AudioWorkletNode | undefined;
	let mic: MediaStreamAudioSourceNode | undefined;
	function clear() {
		for (const source of playing) {
			source.stop();
			source.disconnect();
		}
		playing.clear();
		lowByte = "";
		next = 0;
	}
	function dispose() {
		signal.removeEventListener("abort", dispose);
		clear();
		mic?.disconnect();
		if (capture) {
			capture.port.close();
			capture.disconnect();
			capture = undefined;
		}
		void context.close();
	}
	signal.addEventListener("abort", dispose, { once: true });
	try {
		if (!context.audioWorklet) throw new StartupError("worklet");
		await Promise.all([
			context.resume().catch((error) => {
				throw new StartupError("audioDevice", error);
			}),
			context.audioWorklet.addModule(pcmPath).catch((error) => {
				throw new StartupError("worklet", error);
			}),
		]);
		signal.throwIfAborted();
		mic = context.createMediaStreamSource(call.stream);
		capture = new AudioWorkletNode(context, "companion-pcm", {
			channelCount: 1,
			channelCountMode: "explicit",
			numberOfOutputs: 0,
			processorOptions: { rate: inputRate },
		});
		capture.addEventListener(
			"processorerror",
			() => {
				if (!signal.aborted) call.fail("AudioWorklet processor error");
			},
			{ signal },
		);
		capture.port.addEventListener(
			"message",
			({ data }: MessageEvent<ArrayBuffer>) => {
				if (signal.aborted) return;
				const bytes = new Uint8Array(data);
				onChunk(
					"toBase64" in bytes && typeof bytes.toBase64 === "function"
						? bytes.toBase64()
						: btoa(String.fromCharCode(...bytes)),
				);
			},
			{ signal },
		);
		capture.port.start();
		const lowpass = context.createBiquadFilter();
		lowpass.type = "lowpass";
		lowpass.frequency.value = inputRate * 0.4;
		lowpass.Q.value = -3;
		mic.connect(lowpass).connect(capture);
	} catch (error) {
		if (signal.aborted) throw error;
		dispose();
		throw error instanceof StartupError ? error : new StartupError("audioGraph", error);
	}
	function play(base64: string) {
		if (signal.aborted || !base64) return;
		const bytes = lowByte + atob(base64);
		lowByte = bytes.length % 2 ? bytes.slice(-1) : "";
		if (bytes.length < 2) return;
		const buffer = context.createBuffer(1, Math.floor(bytes.length / 2), outputRate);
		const samples = buffer.getChannelData(0);
		for (let i = 0; i < samples.length; i++) {
			const value = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
			samples[i] = ((value << 16) >> 16) / 32768;
		}
		const source = context.createBufferSource();
		source.buffer = buffer;
		source.connect(context.destination);
		source.addEventListener(
			"ended",
			() => {
				playing.delete(source);
				source.disconnect();
			},
			{ once: true },
		);
		const start = Math.max(next, context.currentTime);
		source.start(start);
		playing.add(source);
		next = start + buffer.duration;
	}
	return { play, clear };
}

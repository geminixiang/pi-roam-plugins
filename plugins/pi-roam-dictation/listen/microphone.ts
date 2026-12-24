import { type Heard, resampled, type Sentence, Sentences } from "./sentences.ts";

export type Trouble = "refused" | "noMicrophone" | "notHere";
export type Listening = { readonly stop: () => void };

const BLOCK = 2_048;

export async function listen(
	onHeard: (heard: Heard, soFar: () => Sentence | undefined) => void,
	onSentence: (sentence: Sentence) => void,
): Promise<Listening | Trouble> {
	const devices = (navigator as { readonly mediaDevices?: MediaDevices }).mediaDevices;
	if (devices === undefined) return "notHere";
	const audio = new AudioContext();
	let stream: MediaStream;
	try {
		stream = await devices.getUserMedia({
			audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
		});
		await audio.resume();
	} catch (error) {
		void audio.close();
		return troubleOf(error);
	}
	const sentences = new Sentences(onSentence);
	const source = audio.createMediaStreamSource(stream);
	const tap = audio.createScriptProcessor(BLOCK, 1, 1);
	tap.onaudioprocess = ({ inputBuffer }) =>
		onHeard(sentences.push(resampled(inputBuffer.getChannelData(0), inputBuffer.sampleRate)), () =>
			sentences.soFar(),
		);
	source.connect(tap);
	tap.connect(audio.destination);
	const awake = await navigator.wakeLock?.request("screen").catch(() => undefined);
	return {
		stop: () => {
			tap.onaudioprocess = null;
			source.disconnect();
			tap.disconnect();
			for (const track of stream.getTracks()) track.stop();
			void audio.close();
			void awake?.release();
			sentences.finish();
		},
	};
}

function troubleOf(error: unknown): Trouble {
	const name = error instanceof Error ? error.name : "";
	if (name === "NotAllowedError" || name === "SecurityError") return "refused";
	return name === "NotFoundError" || name === "OverconstrainedError" ? "noMicrophone" : "notHere";
}

import type { Call, Connect } from "./types.ts";
type Events = Pick<Call, "authorize" | "caption" | "fail" | "ready" | "relay"> & { pending: (n: number) => void };
export function begin(connect: Connect, events: Events) {
	const controller = new AbortController();
	const { signal } = controller;
	let stream: MediaStream | undefined;
	let ready = false;
	let muted = false;
	let pending = 0;
	const seen = new Set<string>();
	const hangup = () => controller.abort();
	function fail(reason: string) {
		if (signal.aborted) return;
		hangup();
		events.fail(reason);
	}
	function update() {
		for (const track of stream?.getAudioTracks() ?? []) track.enabled = ready && !muted;
	}
	async function start() {
		if (!navigator.mediaDevices?.getUserMedia) throw Error("Microphone access requires HTTPS or localhost.");
		const mic = await navigator.mediaDevices.getUserMedia({
			audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
			video: false,
		});
		const stop = () => {
			for (const track of mic.getTracks()) track.stop();
		};
		if (signal.aborted) return stop();
		signal.addEventListener("abort", stop, { once: true });
		for (const track of mic.getTracks())
			track.addEventListener("ended", () => fail("The microphone disconnected."), { signal });
		stream = mic;
		update();
		await connect({
			stream: mic,
			signal,
			fail,
			ready() {
				if (signal.aborted || ready) return;
				ready = true;
				update();
				events.ready();
			},
			caption(speaker, text) {
				if (!signal.aborted && text) events.caption(speaker, text);
			},
			authorize(offer) {
				signal.throwIfAborted();
				return events.authorize(offer);
			},
			async relay(id, message) {
				if (!ready || signal.aborted || !id || !message.trim() || seen.has(id))
					throw Error("Not a new voice request.");
				seen.add(id);
				events.pending(++pending);
				try {
					const answer = await events.relay(crypto.randomUUID(), message);
					signal.throwIfAborted();
					return answer;
				} finally {
					if (!signal.aborted) events.pending(--pending);
				}
			},
		});
	}
	void start().catch((error) =>
		fail(
			error instanceof DOMException && error.name === "NotAllowedError"
				? "Microphone access denied."
				: error instanceof Error && !(error instanceof DOMException)
					? error.message
					: "Could not start the voice call.",
		),
	);
	return {
		hangup,
		mute(value: boolean) {
			muted = value;
			update();
		},
	};
}

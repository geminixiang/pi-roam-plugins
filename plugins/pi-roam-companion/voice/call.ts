import type { Disconnect } from "./disconnect.ts";
import { microphone, StartupError, type Stage } from "./startup.ts";
import type { Call, Connect } from "./types.ts";
type Events = Pick<Call, "authorize" | "caption" | "fail" | "ready" | "relay" | "offer"> & {
	pending: (n: number) => void;
	describe: (stage: Stage | Disconnect["reason"] | "voiceHandshake" | "voiceSetup" | "voiceActive") => string;
};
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
		const mic = await microphone();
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
			offer: (item) => {
				if (!signal.aborted) events.offer?.(item);
			},
			signal,
			fail,
			closed({ opened, reason, code }) {
				const phase = ready ? "voiceActive" : opened ? "voiceSetup" : "voiceHandshake";
				fail(`${events.describe(phase)} (WS ${code}) · ${events.describe(reason)}`);
			},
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
			async relay(id, message, target) {
				if (!ready || signal.aborted || !id || !message.trim() || seen.has(id))
					throw Error("Not a new voice request.");
				seen.add(id);
				events.pending(++pending);
				try {
					const answer = await events.relay(crypto.randomUUID(), message, target);
					signal.throwIfAborted();
					return answer;
				} finally {
					if (!signal.aborted) events.pending(--pending);
				}
			},
		});
	}
	void start().catch((error) => {
		if (signal.aborted) return;
		if (error instanceof Error && !(error instanceof StartupError) && !(error instanceof DOMException))
			return fail(error.message);
		const issue = error instanceof StartupError ? error : new StartupError("voiceConnection", error);
		fail(events.describe(issue.stage) + (issue.message ? ` (${issue.message})` : ""));
	});
	return {
		hangup,
		mute(value: boolean) {
			muted = value;
			update();
		},
	};
}

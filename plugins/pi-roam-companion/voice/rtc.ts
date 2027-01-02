import type { Call } from "./types.ts";
import { wire, type Receive, type Send } from "./wire.ts";
async function gather(pc: RTCPeerConnection, signal: AbortSignal) {
	await pc.setLocalDescription(await pc.createOffer());
	signal.throwIfAborted();
	if (pc.iceGatheringState !== "complete")
		await new Promise<void>((resolve, reject) => {
			const changed = () => {
				if (pc.iceGatheringState === "complete") {
					signal.removeEventListener("abort", cancel);
					pc.removeEventListener("icegatheringstatechange", changed);
					resolve();
				}
			};
			const cancel = () => {
				pc.removeEventListener("icegatheringstatechange", changed);
				reject(signal.reason);
			};
			pc.addEventListener("icegatheringstatechange", changed);
			signal.addEventListener("abort", cancel, { once: true });
		});
	const offer = pc.localDescription?.sdp;
	if (!offer) throw new Error("No local WebRTC offer.");
	return offer;
}
export async function rtc(call: Call, label: string, onEvent: Receive, onOpen?: (send: Send) => void) {
	const { signal, stream } = call;
	signal.throwIfAborted();
	const pc = new RTCPeerConnection();
	const output = new Audio();
	signal.addEventListener(
		"abort",
		() => {
			pc.close();
			output.pause();
			output.srcObject = null;
		},
		{ once: true },
	);
	pc.ontrack = ({ track }) => {
		if (signal.aborted || track.kind !== "audio") return;
		output.srcObject = new MediaStream([track]);
		void output.play().catch(() => {
			if (!signal.aborted) call.fail("The browser blocked voice playback.");
		});
	};
	pc.onconnectionstatechange = () => {
		if (!signal.aborted && pc.connectionState === "failed") call.fail("Voice WebRTC connection failed.");
	};
	for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);
	function attach(channel: RTCDataChannel, opened?: (send: Send) => void) {
		const disconnected = () => {
			if (!signal.aborted) call.fail("Voice data channel ended.");
		};
		channel.addEventListener("close", disconnected, { signal });
		channel.addEventListener("error", disconnected, { signal });
		wire(call, channel, onEvent, opened);
	}
	attach(pc.createDataChannel(label), onOpen);
	pc.ondatachannel = ({ channel }) => {
		if (channel.label === "txt") attach(channel);
		else channel.close();
	};
	const answer = await call.authorize(await gather(pc, signal));
	signal.throwIfAborted();
	await pc.setRemoteDescription({ type: "answer", sdp: answer });
}

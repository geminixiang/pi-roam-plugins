import { instructions } from "./prompt.ts";
import type { Authorize } from "./types.ts";

export const authorize: Authorize = async (key, _workspace, offer) => {
	if (!key.trim() || !offer.trim()) throw new Error("OpenAI voice requires a key and an SDP offer.");
	try {
		const response = await fetch("https://api.openai.com/v1/live/sessions", {
			method: "POST",
			redirect: "error",
			signal: AbortSignal.timeout(20_000),
			headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
			body: JSON.stringify({
				session: {
					model: "gpt-live-1.2",
					audio: { output: { voice: "bailin" } },
					instructions,
					delegation: { type: "client" },
					store: false,
				},
				transport: { type: "webrtc", sdp: offer },
			}),
		});
		if (response.ok) {
			const { transport } = (await response.json()) as { transport?: { type?: unknown; sdp?: unknown } };
			if (
				transport?.type === "webrtc" &&
				typeof transport.sdp === "string" &&
				transport.sdp.trim() &&
				!transport.sdp.includes(key)
			)
				return transport.sdp;
		} else await response.body?.cancel();
	} catch {
		throw new Error("OpenAI voice connection failed.");
	}
	throw new Error("OpenAI voice did not return a WebRTC answer.");
};

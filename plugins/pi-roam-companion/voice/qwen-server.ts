import type { Authorize } from "./types.ts";

export const authorize: Authorize = async (key, workspace, offer) => {
	if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(workspace)) throw new Error("Invalid Qwen workspace ID.");
	if (!key.trim() || !offer.trim()) throw new Error("Qwen voice requires a key and an SDP offer.");
	const url = `https://${workspace}.ap-southeast-1.maas.aliyuncs.com/api/v1/webrtc/realtime?model=qwen3.8-omni-flash-realtime`;
	try {
		const response = await fetch(url, {
			method: "POST",
			redirect: "error",
			signal: AbortSignal.timeout(20_000),
			headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/sdp" },
			body: offer,
		});
		if (response.status === 200) {
			const answer = await response.text();
			if (/^v=0\r?\n/.test(answer) && !answer.includes(key)) return answer;
		} else await response.body?.cancel();
	} catch {
		throw new Error("Qwen voice connection failed.");
	}
	throw new Error("Qwen voice did not return a WebRTC answer.");
};

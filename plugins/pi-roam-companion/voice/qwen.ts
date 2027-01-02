import { instructions } from "./prompt.ts";
import { rtc } from "./rtc.ts";
import type { Connect } from "./types.ts";
import type { Send } from "./wire.ts";

const tool = {
	type: "function",
	name: "relay",
	description: "只在使用者明確要求時，將完整請求一次傳給當前 Pi Roam Agent。不得重送。",
	parameters: {
		type: "object",
		properties: { message: { type: "string" } },
		required: ["message"],
		additionalProperties: false,
	},
};
const session = {
	instructions,
	modalities: ["text", "audio"],
	audio: { output: { voice: "Tina" } },
	turn_detection: { type: "semantic_vad_ec" },
	input_audio_transcription: { model: "qwen3-asr-flash-realtime" },
	tools: [tool],
};

function request(event: Record<string, unknown>) {
	if (event.name !== tool.name || typeof event.arguments !== "string") return;
	try {
		const { message } = JSON.parse(event.arguments);
		if (typeof message === "string" && message.trim()) return message;
	} catch {
		return;
	}
}

export function qwen(open = rtc): Connect {
	return async (call) => {
		const { signal } = call;
		if (signal.aborted) return;
		let send: Send | undefined;
		let ready = false;
		let delegated = false;
		let interrupted = false;
		let responding = false;
		const seen = new Set<string>();
		const results: object[] = [];
		signal.addEventListener(
			"abort",
			() => {
				send = undefined;
				results.length = 0;
				seen.clear();
			},
			{ once: true },
		);

		function flush() {
			if (!send || interrupted || responding || !results.length) return;
			responding = true;
			for (const item of results.splice(0)) send({ type: "conversation.item.create", item });
			send({ type: "response.create" });
		}

		async function relay(id: string, message: string | undefined) {
			let output = "未轉交：請求無效或重複。請勿重試。";
			if (message && !delegated) {
				delegated = true;
				try {
					output = await call.relay(id, message);
				} catch {
					output = "未能取得 Agent 回覆。不要重試或宣稱已完成。";
				}
			}
			if (signal.aborted) return;
			results.push({ type: "function_call_output", call_id: id, output });
			flush();
		}

		await open(call, "oai-events", (event, channel) => {
			if (signal.aborted) return;
			const { type, call_id: id, transcript, delta } = event;
			if (type === "error" || type === "session.finished") return call.fail("Qwen voice session ended.");
			if (type === "session.created" && !send) {
				send = channel;
				send({ type: "session.update", session });
			}
			if (type === "session.updated" && send && !ready) {
				ready = true;
				call.ready();
			}
			if (!ready) return;
			switch (type) {
				case "input_audio_buffer.speech_started":
					interrupted = true;
					delegated = false;
					break;
				case "response.created":
					responding = true;
					interrupted = false;
					break;
				case "conversation.item.input_audio_transcription.completed":
					if (typeof transcript === "string") call.caption("user", transcript);
					break;
				case "response.audio_transcript.delta":
					if (!interrupted && typeof delta === "string") call.caption("assistant", delta);
					break;
				case "response.function_call_arguments.done":
					if (!interrupted && typeof id === "string" && id && !seen.has(id)) {
						seen.add(id);
						void relay(id, request(event)).catch(() => {
							if (!signal.aborted) call.fail("Qwen voice relay failed.");
						});
					}
					break;
				case "response.done": {
					const { response } = event;
					if (response && typeof response === "object" && "status" in response && response.status === "failed")
						return call.fail("Qwen voice response failed.");
					responding = false;
					flush();
					break;
				}
			}
		});
	};
}

export const connect: Connect = qwen();

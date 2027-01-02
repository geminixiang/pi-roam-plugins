import { pcm } from "./pcm.ts";
import { instructions } from "./prompt.ts";
import { socket } from "./socket.ts";
import type { Connect } from "./types.ts";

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
	voice: "eve",
	reasoning: { effort: "none" },
	turn_detection: { type: "server_vad" },
	tools: [tool],
	audio: {
		input: { format: { type: "audio/pcm", rate: 16000 }, transcription: { language_hint: "zh" } },
		output: { format: { type: "audio/pcm", rate: 24000 } },
	},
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

export function grok(audio = pcm, open = socket): Connect {
	return async (call) => {
		const { signal } = call;
		if (signal.aborted) return;
		let ready = false;
		const [player, token] = await Promise.all([
			audio(call, 16000, 24000, (chunk) => {
				if (ready && !signal.aborted) connection.send({ type: "input_audio_buffer.append", audio: chunk });
			}),
			call.authorize(""),
		]);
		if (signal.aborted) return;
		const seen = new Set<string>();
		const results: object[] = [];
		let busy = false;
		let interrupted = false;
		let canRelay = false;
		let resume = false;
		let pending = 0;
		function flush() {
			if (signal.aborted || busy || interrupted || pending || !results.length) return;
			for (const item of results.splice(0)) connection.send({ type: "conversation.item.create", item });
			if (resume) {
				resume = false;
				connection.send({ type: "response.create" });
			}
		}
		async function relay(id: string, message: string | undefined) {
			pending++;
			let output;
			try {
				const allowed = canRelay;
				if (allowed) {
					resume = true;
					canRelay = false;
				}
				if (!message || !allowed) output = { error: "未轉交：請求無效或重複。請勿重試。" };
				else {
					output = { result: await call.relay(id, message) };
				}
			} catch {
				output = { error: "未能取得 Agent 回覆。請勿重試或宣稱已完成。" };
			}
			pending--;
			if (signal.aborted) return;
			results.push({ type: "function_call_output", call_id: id, output: JSON.stringify(output) });
			flush();
		}
		const connection = open(
			call,
			"wss://api.grok.com/v1/realtime?model=grok-voice-3.0",
			[`xai-client-secret.${token}`],
			(event) => {
				if (signal.aborted) return;
				const { type, delta, transcript, call_id: id } = event;
				if (type === "error" || type === "session.closed") {
					call.fail("Grok voice reported an error.");
					return;
				}
				if (!ready && type !== "session.updated") return;
				switch (type) {
					case "session.updated":
						if (!ready) {
							ready = true;
							call.ready();
						}
						break;
					case "input_audio_buffer.speech_started":
						interrupted = true;
						canRelay = true;
						player.clear();
						break;
					case "response.created":
						busy = true;
						interrupted = false;
						break;
					case "response.output_audio.delta":
						if (!interrupted && typeof delta === "string") player.play(delta);
						break;
					case "response.output_audio_transcript.delta":
						if (!interrupted && typeof delta === "string") call.caption("assistant", delta);
						break;
					case "conversation.item.input_audio_transcription.completed":
						if (typeof transcript === "string") call.caption("user", transcript);
						break;
					case "response.function_call_arguments.done":
						if (!interrupted && typeof id === "string" && id && !seen.has(id)) {
							seen.add(id);
							void relay(id, request(event)).catch(() => {
								if (!signal.aborted) call.fail("Grok voice relay failed.");
							});
						}
						break;
					case "response.done":
						if (!interrupted) canRelay = false;
						busy = false;
						flush();
						break;
				}
			},
			(send) => send({ type: "session.update", session }),
		);
	};
}
export const connect: Connect = grok();

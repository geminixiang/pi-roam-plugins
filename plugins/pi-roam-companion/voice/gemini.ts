import { pcm } from "./pcm.ts";
import { socket } from "./socket.ts";
import type { Connect } from "./types.ts";

const endpoint =
	"wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";

type Event = {
	error?: unknown;
	setupComplete?: object;
	serverContent?: {
		interrupted?: boolean;
		inputTranscription?: { text?: string };
		outputTranscription?: { text?: string };
		modelTurn?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] };
	};
	toolCall?: { functionCalls?: { id?: string; name?: string; args?: { message?: string } }[] };
};

export function gemini(audio = pcm, open = socket): Connect {
	return async (call) => {
		const { signal } = call;
		if (signal.aborted) return;
		let ready = false;
		const [player, token] = await Promise.all([
			audio(call, 16000, 24000, (data) => {
				if (ready && !signal.aborted)
					connection.send({ realtimeInput: { audio: { data, mimeType: "audio/pcm;rate=16000" } } });
			}),
			call.authorize(""),
		]);
		if (signal.aborted) return;
		const seen = new Set<string>();
		const pending = new Set<string>();
		let delegated = false;
		async function relay(id: string, message: unknown) {
			let response;
			if (delegated || typeof message !== "string" || !message.trim() || pending.has(message.trim())) {
				response = { error: "請求無效或重複，未轉交。請勿重送。" };
			} else {
				delegated = true;
				pending.add(message.trim());
				try {
					response = { result: await call.relay(id, message) };
				} catch {
					response = { error: "未能取得 Agent 回覆。請勿重試或宣稱已完成。" };
				} finally {
					pending.delete(message.trim());
				}
			}
			if (!signal.aborted)
				connection.send({
					toolResponse: { functionResponses: [{ id, name: "relay", response, scheduling: "WHEN_IDLE" }] },
				});
		}
		const connection = open(
			call,
			`${endpoint}?access_token=${encodeURIComponent(token)}`,
			[],
			(event: Event) => {
				if (signal.aborted) return;
				if (event.error) return call.fail("Gemini Live request failed.");
				if (!ready) {
					if (event.setupComplete) {
						ready = true;
						call.ready();
					}
					return;
				}
				const content = event.serverContent;
				const input = content?.inputTranscription?.text;
				if (typeof input === "string" && input) {
					delegated = false;
					call.caption("user", input);
				}
				if (content?.interrupted) {
					player.clear();
					return;
				}
				const output = content?.outputTranscription?.text;
				if (typeof output === "string" && output) call.caption("assistant", output);
				for (const { inlineData } of content?.modelTurn?.parts ?? []) {
					if (inlineData?.mimeType?.startsWith("audio/pcm") && typeof inlineData.data === "string")
						player.play(inlineData.data);
				}
				for (const { id, name, args } of event.toolCall?.functionCalls ?? []) {
					if (name !== "relay" || typeof id !== "string" || !id || seen.has(id)) continue;
					seen.add(id);
					void relay(id, args?.message).catch(() => {
						if (!signal.aborted) call.fail("Gemini Live relay failed.");
					});
				}
			},
			(send) => send({ setup: { model: "models/gemini-live-1" } }),
		);
	};
}

export const connect: Connect = gemini();

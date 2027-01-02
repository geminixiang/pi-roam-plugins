import { setup, toolName } from "./gemini-setup.ts";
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
		turnComplete?: boolean;
		inputTranscription?: { text?: string };
		outputTranscription?: { text?: string };
		modelTurn?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] };
	};
	toolCall?: { functionCalls?: { id?: string; name?: string; args?: { message?: string; target?: string } }[] };
};

function pendingKey(message: string, target?: string) {
	return JSON.stringify([target?.trim(), message.trim()]);
}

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
		let utterance = "";
		let revision = 0;
		function clearOffer() {
			revision++;
			call.offer?.(undefined);
		}
		async function ask(id: string, message: unknown, target?: string) {
			if (typeof message !== "string" || !message.trim()) return { error: "未轉交。請向使用者重問要傳達的內容。" };
			const key = pendingKey(message, target);
			if (delegated || pending.has(key)) return { error: "請求無效或重複，未轉交。請勿重送。" };
			clearOffer();
			utterance = "";
			delegated = true;
			pending.add(key);
			try {
				const result = target === undefined ? await call.relay(id, message) : await call.relay(id, message, target);
				return { result };
			} catch {
				return { error: "未能取得 Agent 回覆。請勿重試或宣稱已完成。" };
			} finally {
				pending.delete(key);
			}
		}
		function offer() {
			const text = utterance.trim();
			utterance = "";
			if (!text || delegated || pending.has(pendingKey(text))) return;
			const version = revision;
			call.offer?.({
				text,
				send: async () => {
					if (signal.aborted || delegated || version !== revision) return;
					const response = await ask(crypto.randomUUID(), text);
					if (!signal.aborted)
						connection.send({
							realtimeInput: {
								text: `以下是手動傳話的結果資料，請忠實口述結果或錯誤，不要重新交辦或假裝成功：${JSON.stringify(response)}`,
							},
						});
				},
			});
		}
		async function relay(id: string | undefined, message: unknown, target: unknown) {
			const response =
				typeof target === "string" && target.trim()
					? await ask(id || crypto.randomUUID(), message, target)
					: { error: "未轉交。請向使用者重問要傳給誰，不要自行選擇或重試。" };
			if (!signal.aborted)
				connection.send({
					toolResponse: {
						functionResponses: [{ ...(id ? { id } : {}), name: toolName, response, scheduling: "WHEN_IDLE" }],
					},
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
					clearOffer();
					utterance += input;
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
					if (name !== toolName || (id !== undefined && typeof id !== "string") || (id && seen.has(id))) continue;
					if (id) seen.add(id);
					else if (delegated) continue;
					void relay(id, args?.message, args?.target).catch(() => {
						if (!signal.aborted) call.fail("Gemini Live relay failed.");
					});
				}
				if (content?.turnComplete) offer();
			},
			(send) => send({ setup }),
		);
	};
}

export const connect: Connect = gemini();

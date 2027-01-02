import { rtc } from "./rtc.ts";
import type { Connect } from "./types.ts";
import type { Send } from "./wire.ts";

type Fragment = { start: number; end: number; text: string };
const transcriptGrace = 500;
const recentSpeech = 5000;
const appendBytes = 480;

function* parts(text: string) {
	const encoder = new TextEncoder();
	const buffer = new Uint8Array(appendBytes);
	while (text) {
		const { read } = encoder.encodeInto(text, buffer);
		yield text.slice(0, read);
		text = text.slice(read);
	}
}

function timestamp(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function openai(open = rtc): Connect {
	return async (call) => {
		if (call.signal.aborted) return;
		let started = false;
		let through = 0;
		let missingTiming = false;
		let input: Fragment[] = [];
		const requests = new Set<string>();
		const events = new Set<string>();
		const pending = new Set<ReturnType<typeof setTimeout>>();
		call.signal.addEventListener(
			"abort",
			() => {
				for (const timer of pending) clearTimeout(timer);
				pending.clear();
				input = [];
				requests.clear();
				events.clear();
			},
			{ once: true },
		);

		async function delegate(id: string, offset: number, send: Send) {
			if (call.signal.aborted || offset <= through) return;
			const fragments = input.filter((f) => f.start < offset).toSorted((a, b) => a.start - b.start);
			input = input.filter((f) => f.start >= offset);
			const last = fragments.at(-1);
			const aligned =
				!missingTiming &&
				last &&
				offset - last.end <= recentSpeech &&
				fragments.every(
					(f, i) =>
						f.start >= through && f.end <= offset && (!i || f.start - fragments[i - 1].end <= recentSpeech),
				);
			missingTiming = false;
			through = offset;
			const message = fragments.map((f) => f.text).join("");
			let reply = "沒有取得完整的使用者語音，尚未傳話。請使用者再說一次。";
			if (aligned && message.trim()) {
				try {
					reply = await call.relay(id, message);
				} catch {
					reply = "無法取得 Agent 回覆，請使用者查看 Pi Roam 對話。不要重試。";
				}
			}
			if (call.signal.aborted) return;
			for (const content of parts(reply || "Agent 沒有回傳文字。")) {
				if (call.signal.aborted) return;
				send({ type: "session.commentary.append", event_id: crypto.randomUUID(), delegation_id: id, content });
			}
		}

		await open(call, "oai-events", (event, send) => {
			if (call.signal.aborted) return;
			if (event.type === "error" || event.type === "session.closed") {
				call.fail(event.type === "error" ? "OpenAI voice reported an error." : "OpenAI voice session ended.");
				return;
			}
			if (event.type === "session.started" && !started) {
				started = true;
				call.ready();
			}
			if (!started) return;
			if (event.type === "session.input_transcript.delta" || event.type === "session.output_transcript.delta") {
				const { delta, start_ms: start, end_ms: end, event_id: eventId } = event;
				if (typeof delta !== "string" || !delta) return;
				if (typeof eventId === "string") {
					if (events.has(eventId)) return;
					events.add(eventId);
				}
				const user = event.type === "session.input_transcript.delta";
				call.caption(user ? "user" : "assistant", delta);
				if (user) {
					if (!timestamp(start) || !timestamp(end) || end < start) missingTiming = true;
					else if (end > through) input.push({ start, end, text: delta });
				}
				return;
			}
			if (event.type !== "session.delegation.created") return;
			const { delegation, offset_ms: offset } = event;
			if (
				!delegation ||
				typeof delegation !== "object" ||
				!("target" in delegation) ||
				delegation.target !== "client" ||
				!("id" in delegation)
			)
				return;
			const { id } = delegation;
			if (typeof id !== "string" || !id || requests.has(id) || !timestamp(offset)) return;
			requests.add(id);
			const timer = setTimeout(() => {
				pending.delete(timer);
				void delegate(id, offset, send).catch(() => {
					if (!call.signal.aborted) call.fail("OpenAI voice could not receive the reply.");
				});
			}, transcriptGrace);
			pending.add(timer);
		});
	};
}

export const connect: Connect = openai();

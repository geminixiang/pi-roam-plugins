import type { Call } from "./types.ts";
export type Send = (payload: object) => void;
export type Receive = (event: Record<string, unknown>, send: Send) => void;
const decoder = new TextDecoder();
function isEvent(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function wire(
	call: Pick<Call, "signal" | "fail">,
	channel: EventTarget & { send(data: string): void },
	receive: Receive,
	opened?: (send: Send) => void,
) {
	const { signal } = call;
	const send: Send = (payload) => {
		if (signal.aborted) return;
		try {
			channel.send(JSON.stringify(payload));
		} catch {
			call.fail("Voice connection interrupted.");
		}
	};

	channel.addEventListener("open", () => opened?.(send), { signal });
	channel.addEventListener(
		"message",
		(event) => {
			if (!(event instanceof MessageEvent)) return;
			try {
				const data: unknown = event.data;
				if (typeof data !== "string" && !(data instanceof ArrayBuffer)) throw Error();
				const message: unknown = JSON.parse(typeof data === "string" ? data : decoder.decode(data));
				if (!isEvent(message)) throw Error();
				receive(message, send);
			} catch {
				call.fail("Invalid voice response.");
			}
		},
		{ signal },
	);
	const disconnected = () => {
		if (!signal.aborted) call.fail("Voice connection ended.");
	};
	channel.addEventListener("close", disconnected, { signal });
	channel.addEventListener("error", disconnected, { signal });
	return send;
}

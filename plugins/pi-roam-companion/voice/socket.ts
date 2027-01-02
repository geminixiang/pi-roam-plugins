import type { Call } from "./types.ts";
import { wire, type Receive, type Send } from "./wire.ts";
export function socket(call: Call, url: string, protocols: string[], onEvent: Receive, onOpen: (send: Send) => void) {
	call.signal.throwIfAborted();
	const ws = new WebSocket(url, protocols);
	ws.binaryType = "arraybuffer";
	call.signal.addEventListener("abort", () => ws.close(), { once: true });
	return { send: wire(call, ws, onEvent, onOpen) };
}

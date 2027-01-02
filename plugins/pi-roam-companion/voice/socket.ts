import { reasonFor } from "./disconnect.ts";
import type { Call } from "./types.ts";
import { wire, type Receive, type Send } from "./wire.ts";
export function socket(
	call: Pick<Call, "fail" | "closed" | "signal">,
	url: string,
	protocols: string[],
	onEvent: Receive,
	onOpen: (send: Send) => void,
) {
	call.signal.throwIfAborted();
	const ws = new WebSocket(url, protocols);
	ws.binaryType = "arraybuffer";
	call.signal.addEventListener("abort", () => ws.close(), { once: true });
	let opened = false;
	ws.addEventListener(
		"close",
		({ code, reason }) => {
			if (!call.signal.aborted) call.closed({ opened, code, reason: reasonFor(code, reason) });
		},
		{ signal: call.signal },
	);
	return {
		send: wire(call, ws, onEvent, (send) => {
			opened = true;
			onOpen(send);
		}),
	};
}

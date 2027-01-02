import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { socket } from "../voice/socket.ts";
import { reasonFor } from "../voice/disconnect.ts";

function connection(t: TestContext) {
	const controller = new AbortController();
	const closed = t.mock.fn();
	const native = globalThis.WebSocket;
	let emit: (event: Event) => boolean;
	class MockSocket extends EventTarget {
		constructor() {
			super();
			emit = (event) => this.dispatchEvent(event);
		}
		close() {}
	}
	Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: MockSocket });
	t.after(() => {
		controller.abort();
		Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: native });
	});
	socket(
		{ signal: controller.signal, fail: assert.fail, closed },
		"wss://example.org",
		[],
		() => {},
		() => {},
	);
	return { emit: (event: Event) => emit(event), closed, stop: () => controller.abort() };
}
it("waits for the close frame instead of masking its code with the generic error event", (t) => {
	const { emit, closed } = connection(t);
	emit(new Event("error"));
	assert.equal(closed.mock.callCount(), 0);
	emit(new CloseEvent("close", { code: 1006 }));
	assert.deepEqual(closed.mock.calls[0].arguments, [{ code: 1006, opened: false, reason: "voiceTransport" }]);
});
it("reports setup errors without forwarding raw close reasons", (t) => {
	const { emit, closed } = connection(t);
	emit(new Event("open"));
	emit(new CloseEvent("close", { code: 1007, reason: "invalid language code, private token" }));
	assert.deepEqual(closed.mock.calls[0].arguments, [{ code: 1007, opened: true, reason: "voiceLanguage" }]);
});
it("never reports intentional hangup as remote failure", (t) => {
	const { emit, closed, stop } = connection(t);
	stop();
	emit(new CloseEvent("close", { code: 1000 }));
	assert.equal(closed.mock.callCount(), 0);
});
it("does not infer a billing problem from ambiguous policy or service failures", () => {
	assert.equal(reasonFor(1008, ""), "voicePolicy");
	assert.equal(reasonFor(1011, ""), "voiceService");
	assert.equal(reasonFor(1011, "Quota exceeded"), "voiceQuota");
	assert.equal(reasonFor(1008, "models/test not found"), "voiceModel");
	assert.equal(reasonFor(1008, "User location is not supported"), "voiceRegion");
});

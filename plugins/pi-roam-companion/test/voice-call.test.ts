import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { begin } from "../voice/call.ts";
import type { Call, Connect } from "../voice/types.ts";
import { wire } from "../voice/wire.ts";

function microphone(t: TestContext) {
	const track = Object.assign(new EventTarget(), { enabled: true, stop: t.mock.fn() });
	const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
	const permission = Promise.withResolvers<typeof stream>();
	Object.defineProperty(navigator, "mediaDevices", {
		configurable: true,
		value: { getUserMedia: () => permission.promise },
	});
	t.after(() => {
		Reflect.deleteProperty(navigator, "mediaDevices");
	});
	return { track, grant: () => permission.resolve(stream), reject: permission.reject };
}
function events() {
	return {
		pending: () => {},
		authorize: async () => "",
		caption: () => {},
		fail: assert.fail,
		describe: (stage: string) => stage,
		ready: () => {},
		relay: async () => "",
	};
}
it("releases a microphone granted after hanging up without connecting to a provider", async (t) => {
	const { track, grant } = microphone(t);
	const connect = t.mock.fn<Connect>(async () => {});
	const call = begin(connect, events());
	call.hangup();
	grant();
	await setImmediate();
	assert.equal(track.stop.mock.callCount(), 1);
	assert.equal(connect.mock.callCount(), 0);
});
it("keeps audio off before readiness, deduplicates relay and drops late replies without touching a new call", async (t) => {
	const { track, grant } = microphone(t);
	const live = Promise.withResolvers<Call>();
	const answer = Promise.withResolvers<string>();
	const relay = t.mock.fn(async () => answer.promise);
	const pending: number[] = [];
	const active = begin(async (call) => live.resolve(call), { ...events(), pending: (n) => pending.push(n), relay });
	grant();
	const call = await live.promise;
	assert.equal(track.enabled, false);
	await assert.rejects(call.relay("invalid", "test"));
	call.ready();
	assert.equal(track.enabled, true);
	active.mute(true);
	assert.equal(track.enabled, false);
	active.mute(false);
	assert.equal(track.enabled, true);
	const result = call.relay("id", "message");
	await assert.rejects(call.relay("id", "message"));
	active.hangup();
	answer.resolve("late");
	await assert.rejects(result);
	assert.deepEqual(pending, [1]);
	assert.equal(relay.mock.callCount(), 1);
	assert.equal(track.stop.mock.callCount(), 1);
});
it("accepts binary and text JSON events and detaches both directions when the call ends", () => {
	const channel = new EventTarget();
	const sent: string[] = [];
	const aborted = new AbortController();
	const received: unknown[] = [];
	const send = wire(
		{ signal: aborted.signal, fail: assert.fail },
		Object.assign(channel, { send: (data: string) => sent.push(data) }),
		(event) => received.push(event),
	);
	const text = JSON.stringify({ delta: "台灣" });
	for (const data of [text, new TextEncoder().encode(text).buffer])
		channel.dispatchEvent(new MessageEvent("message", { data }));
	send({ delta: "台灣" });
	aborted.abort();
	send({ unexpected: true });
	channel.dispatchEvent(new MessageEvent("message", { data: "bad" }));
	assert.deepEqual(sent, [text]);
	assert.deepEqual(received, [{ delta: "台灣" }, { delta: "台灣" }]);
});

for (const [code, expected] of [
	["NotFoundError", "noMicrophone"],
	["NotAllowedError", "blockedMicrophone"],
	["NotReadableError", "busyMicrophone"],
	["AbortError", "busyMicrophone"],
]) {
	it(`reports microphone ${code} without opening a voice connection`, async (t) => {
		const { reject } = microphone(t);
		const fail = Promise.withResolvers<string>();
		const connect = t.mock.fn<Connect>(async () => {});
		begin(connect, { ...events(), fail: fail.resolve });
		reject(new DOMException("private device name", code));
		assert.equal(await fail.promise, `${expected} (${code})`);
		assert.equal(connect.mock.callCount(), 0);
	});
}
it("separates connection errors from microphone errors without showing the secret URL", async (t) => {
	const { grant, track } = microphone(t);
	const fail = Promise.withResolvers<string>();
	begin(
		async () => {
			throw new DOMException("token URL", "SecurityError");
		},
		{ ...events(), fail: fail.resolve },
	);
	grant();
	assert.equal(await fail.promise, "voiceConnection (SecurityError)");
	assert.equal(track.stop.mock.callCount(), 1);
});

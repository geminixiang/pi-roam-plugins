import assert from "node:assert/strict";
import { it } from "node:test";
import { setImmediate } from "node:timers/promises";
import { authorize } from "../voice/grok-server.ts";
import { grok } from "../voice/grok.ts";
import { instructions } from "../voice/prompt.ts";
import type { Call } from "../voice/types.ts";

it("exchanges the server key for only the ephemeral value with redirects disabled", async (t) => {
	const replies = [
		Response.json({ value: "short", other: "private" }),
		new Response("private", { status: 403 }),
		Response.json({ value: "private" }),
		new Response("not-json-private"),
	];
	const fetcher = t.mock.method(globalThis, "fetch", () => replies.shift());
	assert.equal(await authorize("private", "workspace", ""), "short");
	const [url, init] = fetcher.mock.calls[0].arguments;
	assert.equal(url, "https://api.grok.com/v1/realtime/client_secrets");
	assert.partialDeepStrictEqual(init, {
		method: "POST",
		redirect: "error",
		headers: { Authorization: "Bearer private" },
		body: JSON.stringify({ expires_after: { seconds: 60 } }),
	});
	for (let i = 0; i < 3; i++)
		await assert.rejects(authorize("private", "workspace", ""), { message: "Grok voice authorization failed." });
});

function fixture() {
	const controller = new AbortController();
	const sent: object[] = [];
	const failures: string[] = [];
	const captions: string[] = [];
	const playback: string[] = [];
	const requests: Parameters<Call["relay"]>[] = [];
	const result = Promise.withResolvers<string>();
	let ready = 0;
	const call: Call = {
		signal: controller.signal,
		stream: {} as MediaStream,
		authorize: async (offer) => {
			assert.equal(offer, "");
			return "short";
		},
		ready: () => {
			ready++;
		},
		closed: () => assert.fail(),
		fail: (message) => {
			failures.push(message);
			controller.abort();
		},
		caption: (who, delta) => captions.push(`${who}:${delta}`),
		relay: (...args) => {
			requests.push(args);
			return args[0] === "fast" ? Promise.resolve("快速回報") : result.promise;
		},
	};
	let mic!: (chunk: string) => void;
	let receive!: (event: Record<string, unknown>) => void;
	const send = (message: object) => {
		sent.push(message);
	};
	const connect = grok(
		async (_call, input, output, chunk) => {
			assert.deepEqual([input, output], [16000, 24000]);
			mic = chunk;
			return { play: (text) => playback.push(text), clear: () => playback.push("clear") };
		},
		(_call, url, protocols, onEvent, onOpen) => {
			assert.equal(url, "wss://api.grok.com/v1/realtime?model=grok-voice-3.0");
			assert.deepEqual(protocols, ["xai-client-secret.short"]);
			receive = (event) => onEvent(event, send);
			onOpen(send);
			return { send };
		},
	);
	return {
		start: () => connect(call),
		controller,
		failures,
		requests,
		result,
		captions,
		playback,
		sent,
		ready: () => ready,
		mic: () => mic("mic"),
		event: (type: string, fields: object = {}) => receive({ type, ...fields }),
	};
}
const tool = {
	call_id: "one",
	name: "relay",
	arguments: JSON.stringify({ message: "先不要部署，請確認狀態。", target: "狐狸" }),
};
const invoke = "response.function_call_arguments.done";

it("mic starts after session.updated, captions are deltas and VAD clears stale playback", async () => {
	const f = fixture();
	await f.start();
	f.mic();
	assert.equal(f.sent.length, 1);
	assert.partialDeepStrictEqual(f.sent[0], {
		type: "session.update",
		session: {
			instructions,
			tools: [{ type: "function", name: "relay", parameters: { required: ["target", "message"] } }],
			reasoning: { effort: "none" },
			turn_detection: { type: "server_vad" },
			audio: { input: { transcription: { language_hint: "zh" } } },
		},
	});
	f.event("session.updated");
	f.event("session.updated");
	assert.equal(f.ready(), 1);
	f.mic();
	assert.deepEqual(f.sent[1], { type: "input_audio_buffer.append", audio: "mic" });
	f.event("conversation.item.input_audio_transcription.completed", { transcript: "早" });
	f.event("response.output_audio_transcript.delta", { delta: "安" });
	f.event("response.output_audio.delta", { delta: "a" });
	f.event("input_audio_buffer.speech_started");
	f.event("response.output_audio.delta", { delta: "stale" });
	assert.deepEqual(f.playback, ["a", "clear"]);
	assert.deepEqual(f.captions, ["user:早", "assistant:安"]);
});

it("relay once per user turn, keep streaming while waiting, continue after all tool results", async () => {
	const f = fixture();
	await f.start();
	f.event("session.updated");
	f.event("input_audio_buffer.speech_started");
	f.event("response.created");
	f.event(invoke, tool);
	f.event(invoke, tool);
	f.event(invoke, { ...tool, call_id: "two" });
	f.event("response.done");
	f.mic();
	assert.deepEqual(f.requests, [["one", "先不要部署，請確認狀態。", "狐狸"]]);
	assert.equal(f.sent.length, 2);
	f.event("input_audio_buffer.speech_started");
	const answer = "結果".repeat(5000);
	f.result.resolve(answer);
	await setImmediate();
	assert.equal(f.sent.length, 2);
	f.event("response.created");
	f.event("response.done");
	assert.equal(f.sent.length, 5);
	assert.partialDeepStrictEqual(f.sent[3], {
		type: "conversation.item.create",
		item: { type: "function_call_output", call_id: "one", output: JSON.stringify({ result: answer }) },
	});
	assert.deepEqual(f.sent[4], { type: "response.create" });
});

it("relay failure is generic; no late sends on abort", async () => {
	for (const abort of [false, true]) {
		const f = fixture();
		await f.start();
		f.event("session.updated");
		f.event("input_audio_buffer.speech_started");
		f.event("response.created");
		f.event(invoke, tool);
		f.event("response.done");
		if (abort) {
			f.controller.abort();
			f.mic();
		}
		f.result.reject(Error("private"));
		await setImmediate();
		assert.equal(f.sent.length, abort ? 1 : 3);
		assert.doesNotMatch(JSON.stringify(f.sent), /private/);
	}
});

it("errors before ready never expose provider payloads, and aborted startup opens no connection", async () => {
	const early = fixture();
	await early.start();
	early.event("error", { error: { message: "sensitive" } });
	assert.deepEqual(early.failures, ["Grok voice reported an error."]);
	early.event("session.updated");
	assert.equal(early.ready(), 0);
	const stopped = fixture();
	const pending = stopped.start();
	stopped.controller.abort();
	await pending;
	assert.deepEqual(stopped.sent, []);
});

it("no tool until a user turn; malformed tools and agent follow-up calls cannot delegate", async () => {
	const f = fixture();
	await f.start();
	f.event("session.updated");
	f.event("response.created");
	f.event(invoke, tool);
	f.event("response.done");
	f.event("input_audio_buffer.speech_started");
	f.event("response.created");
	f.event(invoke, { ...tool, call_id: "two", arguments: "not json" });
	f.event("response.done");
	f.event("response.created");
	f.event(invoke, { ...tool, call_id: "three" });
	f.event("response.done");
	assert.deepEqual(f.requests, []);
});

it("requires a spoken target or an explicit routing marker, never silently defaults", async () => {
	const f = fixture();
	await f.start();
	f.event("session.updated");
	for (const [i, target] of [undefined, 42, " ", null].entries()) {
		f.event("input_audio_buffer.speech_started");
		f.event("response.created");
		f.event(invoke, { ...tool, call_id: `bad-${i}`, arguments: JSON.stringify({ message: "查進度", target }) });
		f.event("response.done");
		assert.match(JSON.stringify(f.sent.at(-2)), /重新詢問/);
	}
	assert.deepEqual(f.requests, []);
});

it("a later recipient can answer while an earlier relay is pending", async () => {
	const f = fixture();
	await f.start();
	f.event("session.updated");
	for (const event of [
		tool,
		{ ...tool, call_id: "fast", arguments: JSON.stringify({ message: "確認即可", target: "last" }) },
	]) {
		f.event("input_audio_buffer.speech_started");
		f.event("response.created");
		f.event(invoke, event);
		f.event("response.done");
	}
	await setImmediate();
	assert.deepEqual(f.requests.at(-1), ["fast", "確認即可", "last"]);
	assert.match(JSON.stringify(f.sent.at(-2)), /快速回報/);
	f.result.resolve("慢速回報");
	await setImmediate();
	f.event("response.created");
	f.event("response.done");
	assert.match(JSON.stringify(f.sent.at(-2)), /慢速回報/);
});

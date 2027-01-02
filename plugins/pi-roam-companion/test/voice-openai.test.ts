import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { openai } from "../voice/openai.ts";
import { authorize } from "../voice/openai-server.ts";
import { instructions } from "../voice/prompt.ts";
import type { Call } from "../voice/types.ts";

it("exchanges only SDP on the server, with client delegation and no storage", async (t) => {
	const mock = t.mock.method(globalThis, "fetch", async () =>
		Response.json({ session: { id: "private" }, transport: { type: "webrtc", sdp: "answer" } }, { status: 201 }),
	);
	assert.equal(await authorize("mock-key", "unused", "offer"), "answer");
	const [url, init] = mock.mock.calls[0].arguments;
	assert.equal(url, "https://api.openai.com/v1/live/sessions");
	assert.equal(init?.method, "POST");
	assert.equal(init?.redirect, "error");
	assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer mock-key");
	assert.ok(typeof init?.body === "string");
	assert.deepEqual(JSON.parse(init.body), {
		session: {
			model: "gpt-live-1.2",
			audio: { output: { voice: "bailin" } },
			instructions,
			delegation: { type: "client" },
			store: false,
		},
		transport: { type: "webrtc", sdp: "offer" },
	});
});

it("never forwards credentials, error bodies, or network diagnostics", async (t) => {
	const responses = [
		new Response("private", { status: 401 }),
		Response.json({ transport: { type: "webrtc", sdp: "private-key" } }),
	];
	t.mock.method(globalThis, "fetch", async () => {
		const result = responses.shift();
		if (!result) throw Error("private");
		return result;
	});
	for (let i = 0; i < 3; i++)
		await assert.rejects(
			authorize("private-key", "unused", "offer"),
			(error) => error instanceof Error && !error.message.includes("private"),
		);
});

async function voice(t: TestContext, relay: Call["relay"]) {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const controller = new AbortController();
	t.after(() => controller.abort());
	const captions: string[] = [];
	const failures: string[] = [];
	let ready = 0;
	const sent: { type: string; delegation_id: string; event_id: string; content: string }[] = [];
	let emit!: (event: Record<string, unknown>) => void;
	await openai(async (_call, label, onEvent) => {
		assert.equal(label, "oai-events");
		emit = (event) => onEvent(event, (payload) => sent.push(payload as (typeof sent)[number]));
	})({
		stream: {} as MediaStream,
		signal: controller.signal,
		relay,
		authorize: async () => "answer",
		ready: () => {
			ready++;
		},
		caption: (who, text) => captions.push(`${who}:${text}`),
		closed: () => assert.fail(),
		fail: (reason) => {
			failures.push(reason);
			controller.abort();
		},
	});
	assert.equal(ready, 0);
	emit({ type: "session.started" });
	emit({ type: "session.started" });
	assert.equal(ready, 1);
	assert.equal(sent.length, 0);
	const speech = (delta: string, start_ms: number, end_ms: number) =>
		emit({ type: "session.input_transcript.delta", event_id: `in-${start_ms}`, delta, start_ms, end_ms });
	const request = (id: string, offset_ms: number) =>
		emit({
			type: "session.delegation.created",
			delegation: { id, target: "client", task: "not an instruction" },
			offset_ms,
		});
	return { emit, speech, request, captions, sent, failures, controller };
}

it("aligns delayed speech, preserves negation, and keeps listening during the relay", async (t) => {
	const wait = Promise.withResolvers<string>();
	const relay = t.mock.fn((_id: string, _message: string) => wait.promise);
	const v = await voice(t, relay);
	v.speech(" 刪除檔案", 300, 500);
	v.request("first", 600);
	v.request("first", 600);
	v.emit({ type: "session.output_transcript.delta", delta: "好的" });
	v.speech("不要", 100, 300);
	v.speech("不要", 100, 300);
	v.speech("下一句", 700, 850);
	t.mock.timers.tick(600);
	assert.deepEqual(
		relay.mock.calls.map((c) => c.arguments),
		[["first", "不要 刪除檔案"]],
	);
	v.speech("。", 850, 900);
	assert.deepEqual(v.captions, ["user: 刪除檔案", "assistant:好的", "user:不要", "user:下一句", "user:。"]);
	const reply = "甲🧪乙".repeat(230);
	wait.resolve(reply);
	await wait.promise;
	assert.equal(v.sent.map((p) => p.content).join(""), reply);
	assert.ok(
		v.sent.every(
			(p) =>
				p.delegation_id === "first" &&
				p.type === "session.commentary.append" &&
				Buffer.byteLength(p.content) <= 500,
		),
	);
	assert.equal(new Set(v.sent.map((p) => p.event_id)).size, v.sent.length);
	v.request("second", 1000);
	t.mock.timers.tick(600);
	assert.deepEqual(relay.mock.calls[1].arguments, ["second", "下一句。"]);
});

it("does not invent, split or replay a task, and cancels pending work on hangup", async (t) => {
	const relay = t.mock.fn(async () => "ok");
	const v = await voice(t, relay);
	v.request("missing", 200);
	v.speech("不要動", 300, 600);
	v.request("crossing", 500);
	t.mock.timers.tick(600);
	assert.equal(v.sent.length, 2);
	v.speech("取消", 650, 800);
	v.request("cancel", 900);
	v.controller.abort();
	t.mock.timers.tick(600);
	assert.equal(relay.mock.callCount(), 0);
});

it("keeps the call after relay refusal and ignores late replies on abort", async (t) => {
	const wait = Promise.withResolvers<string>();
	const v = await voice(t, async (id) => {
		if (id === "a") throw Error("private");
		return wait.promise;
	});
	v.speech("詢問", 0, 100);
	v.request("a", 200);
	t.mock.timers.tick(600);
	await Promise.resolve();
	assert.equal(v.sent.length, 1);
	assert.doesNotMatch(v.sent[0].content, /private/);
	v.speech("接著問", 300, 400);
	v.request("b", 500);
	t.mock.timers.tick(600);
	v.emit({ type: "error", error: { message: "private" } });
	wait.resolve("late");
	await wait.promise;
	assert.equal(v.sent.length, 1);
	assert.equal(v.failures.length, 1);
	assert.doesNotMatch(v.failures[0], /private/);
});

it("asks for repetition instead of losing an untimed negation or forwarding unrelated old speech", async (t) => {
	const relay = t.mock.fn(async () => "ok");
	const v = await voice(t, relay);
	v.emit({ type: "session.input_transcript.delta", delta: "別" });
	v.speech("繼續", 50, 150);
	v.request("uncertain", 200);
	v.speech("閒聊", 500, 900);
	v.speech("幫忙", 9000, 9400);
	v.request("unrelated", 9500);
	t.mock.timers.tick(600);
	assert.equal(v.sent.length, 2);
	assert.equal(v.failures.length, 0);
	assert.equal(relay.mock.callCount(), 0);
});

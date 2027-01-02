import assert from "node:assert/strict";
import { it } from "node:test";
import { setImmediate } from "node:timers/promises";
import { instructions } from "../voice/prompt.ts";
import { authorize } from "../voice/qwen-server.ts";
import { qwen } from "../voice/qwen.ts";
import type { Call } from "../voice/types.ts";
import type { Receive } from "../voice/wire.ts";

it("exchanges SDP only at a Singapore workspace and never relays upstream errors or keys", async (t) => {
	const answer = "v=0\r\ns=answer\r\n";
	const replies = [
		new Response(answer),
		new Response("private", { status: 403 }),
		new Response(`${answer}private`),
		Response.json({ error: "private" }),
	];
	const fetcher = t.mock.method(globalThis, "fetch", () => replies.shift());
	for (const workspace of ["", "x.y", "bad/", "user@host", "-x", "x-", "w".repeat(64), "w\n"]) {
		await assert.rejects(authorize("private", workspace, "offer"), /workspace/);
	}
	assert.equal(fetcher.mock.callCount(), 0);
	assert.equal(await authorize("private", "ws-1", "offer"), answer);
	const [url, init] = fetcher.mock.calls[0].arguments;
	assert.equal(
		url,
		"https://ws-1.ap-southeast-1.maas.aliyuncs.com/api/v1/webrtc/realtime?model=qwen3.8-omni-flash-realtime",
	);
	assert.partialDeepStrictEqual(init, {
		method: "POST",
		redirect: "error",
		body: "offer",
		headers: { Authorization: "Bearer private", "Content-Type": "application/sdp" },
	});
	for (let i = 0; i < 3; i++)
		await assert.rejects(authorize("private", "ws-1", "offer"), {
			message: "Qwen voice did not return a WebRTC answer.",
		});
});

async function fixture() {
	const controller = new AbortController();
	const sent: object[] = [];
	const requests: Parameters<Call["relay"]>[] = [];
	const captions: string[][] = [];
	const failures: string[] = [];
	const reply = Promise.withResolvers<string>();
	let ready = 0;
	let receive: Receive;
	const call: Call = {
		signal: controller.signal,
		stream: {} as MediaStream,
		authorize: async () => assert.fail(),
		ready: () => {
			ready++;
		},
		caption: (...args) => captions.push(args),
		relay: (...args) => {
			requests.push(args);
			return args[0] === "fast" ? Promise.resolve("快速回報") : reply.promise;
		},
		closed: () => assert.fail(),
		fail: (message) => {
			failures.push(message);
			controller.abort();
		},
	};
	await qwen(async (_, label, handler) => {
		assert.equal(label, "oai-events");
		receive = handler;
	})(call);
	const send = (payload: object) => sent.push(payload);
	const emit = (type: string, fields: object = {}) => receive({ type, ...fields }, send);
	emit("session.created");
	emit("session.created");
	assert.equal(ready, 0);
	assert.equal(sent.length, 1);
	assert.partialDeepStrictEqual(sent.shift(), {
		type: "session.update",
		session: {
			instructions,
			tools: [{ type: "function", name: "relay", parameters: { required: ["target", "message"] } }],
			turn_detection: { type: "semantic_vad_ec" },
		},
	});
	emit("session.updated");
	emit("session.updated");
	assert.equal(ready, 1);
	const tool = (id: string, target: unknown = "Pi") =>
		emit("response.function_call_arguments.done", {
			call_id: id,
			name: "relay",
			arguments: JSON.stringify({ message: "查進度，不要改檔。", target }),
		});
	return { emit, tool, requests, reply, sent, captions, failures, controller };
}

it("keeps listening while waiting and resumes once with the full result after an interruption", async () => {
	const { emit, tool, requests, reply, sent, captions } = await fixture();
	emit("response.created");
	tool("a");
	tool("a");
	emit("response.done");
	emit("input_audio_buffer.speech_started");
	tool("late");
	emit("conversation.item.input_audio_transcription.completed", { transcript: "等一下" });
	const output = "完整回覆".repeat(5000);
	reply.resolve(output);
	await setImmediate();
	emit("response.created");
	emit("response.audio_transcript.delta", { delta: "好的" });
	assert.deepEqual(captions, [
		["user", "等一下"],
		["assistant", "好的"],
	]);
	assert.deepEqual(requests, [["a", "查進度，不要改檔。", "Pi"]]);
	assert.equal(sent.length, 0);
	emit("response.done");
	assert.deepEqual(sent, [
		{ type: "conversation.item.create", item: { type: "function_call_output", call_id: "a", output } },
		{ type: "response.create" },
	]);
	emit("response.created");
	tool("feedback");
	assert.equal(requests.length, 1);
});

it("does not delegate twice, leak rejections, or deliver results after hangup", async () => {
	const { emit, tool, requests, reply, sent, failures } = await fixture();
	emit("response.created");
	tool("a");
	tool("b");
	reply.reject(new Error("private"));
	await setImmediate();
	emit("response.done");
	assert.equal(requests.length, 1);
	assert.equal(sent.length, 3);
	assert.doesNotMatch(JSON.stringify(sent), /private/);
	assert.deepEqual(failures, []);
	const second = await fixture();
	second.tool("c");
	second.emit("error", { error: "private" });
	assert.ok(second.controller.signal.aborted);
	second.reply.resolve("late");
	await setImmediate();
	assert.deepEqual(second.sent, []);
	assert.deepEqual(second.failures, ["Qwen voice session ended."]);
});

it("ignores partial tool arguments and never exposes a failed response", async () => {
	const { emit, requests, failures } = await fixture();
	emit("response.function_call_arguments.delta", { name: "relay", call_id: "partial" });
	emit("response.function_call_arguments.done", { name: "relay", call_id: "bad", arguments: "{" });
	emit("response.done", { response: { status: "failed", status_details: "private" } });
	assert.deepEqual(requests, []);
	assert.deepEqual(failures, ["Qwen voice response failed."]);
});

it("asks again on invalid or absent target without delivering", async () => {
	const { emit, requests, sent } = await fixture();
	for (const [i, target] of [undefined, false, " ", null].entries()) {
		emit("input_audio_buffer.speech_started");
		emit("response.created");
		emit("response.function_call_arguments.done", {
			name: "relay",
			call_id: `bad-${i}`,
			arguments: JSON.stringify({ message: "查進度", target }),
		});
		emit("response.done");
		assert.match(JSON.stringify(sent.at(-2)), /重新詢問/);
	}
	assert.deepEqual(requests, []);
});

it("dispatches to a second spoken name before the first reply", async () => {
	const { emit, tool, requests, sent, reply } = await fixture();
	for (const [id, target] of [
		["first", "阿橘"],
		["fast", "House"],
	]) {
		emit("input_audio_buffer.speech_started");
		emit("response.created");
		tool(id, target);
		emit("response.done");
	}
	await setImmediate();
	assert.deepEqual(requests, [
		["first", "查進度，不要改檔。", "阿橘"],
		["fast", "查進度，不要改檔。", "House"],
	]);
	assert.match(JSON.stringify(sent.at(-2)), /快速回報/);
	reply.resolve("慢速回報");
	await setImmediate();
	emit("response.created");
	emit("response.done");
	assert.match(JSON.stringify(sent.at(-2)), /慢速回報/);
});

import assert from "node:assert/strict";
import { it } from "node:test";
import { setImmediate } from "node:timers/promises";
import { authorize } from "../voice/gemini-server.ts";
import { gemini } from "../voice/gemini.ts";
import { setup as liveSetup, toolName } from "../voice/gemini-setup.ts";
import { instructions } from "../voice/prompt.ts";
import type { Call, Offer } from "../voice/types.ts";

const token = "auth_tokens/short+token=";
it("constrains a single-use Gemini Live token on the server and never returns upstream credentials or errors", async (t) => {
	const responses = [
		Response.json({ name: token, other: "private" }),
		new Response("private", { status: 403 }),
		Response.json({ name: "private" }),
		Response.json({ name: "auth_tokens/private" }),
		Response.json({ error: "private" }),
		new Response("private"),
	];
	const fetcher = t.mock.method(globalThis, "fetch", () => responses.shift());
	assert.equal(await authorize("private", "", ""), token);
	const [url, init] = fetcher.mock.calls[0].arguments;
	assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/auth_tokens");
	assert.equal(init?.method, "POST");
	assert.equal(init?.redirect, "error");
	assert.ok(init?.signal);
	assert.equal(new Headers(init.headers).get("x-goog-api-key"), "private");
	assert.ok(typeof init.body === "string");
	const body = JSON.parse(init.body);
	assert.equal(body.uses, 1);
	const setup = body.bidiGenerateContentSetup;
	assert.equal(setup.model, "models/gemini-live-1");
	assert.deepEqual(setup, liveSetup);
	assert.ok(setup.systemInstruction.parts[0].text.includes(instructions));
	assert.ok(setup.systemInstruction.parts[0].text.includes(toolName));
	assert.ok(!("speechConfig" in setup.generationConfig));
	assert.match(setup.systemInstruction.parts[0].text, /台灣華語/);
	assert.deepEqual(setup.generationConfig.responseModalities, ["AUDIO"]);
	assert.deepEqual(setup.inputAudioTranscription, {});
	assert.deepEqual(setup.outputAudioTranscription, {});
	assert.partialDeepStrictEqual(setup.tools, [
		{
			functionDeclarations: [
				{
					name: "ask_pi_roam_agent",
					behavior: "NON_BLOCKING",
					parameters: {
						required: ["target", "message"],
						properties: { target: { type: "STRING" }, message: { type: "STRING" } },
					},
				},
			],
		},
	]);
	while (responses.length)
		await assert.rejects(authorize("private", "", ""), { message: "Gemini Live authorization failed." });
});

async function fixture() {
	const controller = new AbortController();
	const result = Promise.withResolvers<string>();
	const sent: object[] = [];
	const send = (payload: object) => {
		sent.push(payload);
	};
	const requests: Parameters<Call["relay"]>[] = [];
	const heard: string[] = [];
	let mic!: (data: string) => void;
	let receive!: (event: Record<string, unknown>) => void;
	let offer: Offer | undefined;
	const call: Call = {
		offer: (value) => {
			offer = value;
		},
		signal: controller.signal,
		stream: {} as MediaStream,
		authorize: async (sdp) => {
			assert.equal(sdp, "");
			return token;
		},
		ready: () => heard.push("ready"),
		caption: (who, text) => heard.push(`${who}:${text}`),
		closed: () => assert.fail(),
		fail: (message) => {
			heard.push(message);
			controller.abort();
		},
		relay: (...args) => {
			requests.push(args);
			return result.promise;
		},
	};
	await gemini(
		async (_call, input, output, chunk) => {
			assert.deepEqual([input, output], [16000, 24000]);
			mic = chunk;
			return { play: (data) => heard.push(`play:${data}`), clear: () => heard.push("clear") };
		},
		(_call, url, protocols, event, open) => {
			assert.equal(
				url,
				`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`,
			);
			assert.deepEqual(protocols, []);
			receive = (data) => event(data, send);
			open(send);
			return { send };
		},
	)(call);
	const relay = (id: string, message: unknown, target: unknown = "Pi") =>
		receive({ toolCall: { functionCalls: [{ id, name: "ask_pi_roam_agent", args: { message, target } }] } });
	return { controller, result, sent, requests, heard, mic, receive, relay, offered: () => offer };
}

it("waits for setupComplete, keeps audio flowing while the agent works, and speaks the complete result when idle", async () => {
	const f = await fixture();
	f.mic("early");
	assert.deepEqual(f.sent, [{ setup: liveSetup }]);
	f.receive({ setupComplete: {} });
	f.receive({ setupComplete: {} });
	const text = "請查進度，不要部署。";
	f.receive({ serverContent: { inputTranscription: { text } } });
	f.relay("first", text);
	f.relay("first", text);
	f.relay("repeat", text);
	assert.deepEqual(f.requests, [["first", text, "Pi"]]);
	f.mic("mic");
	assert.deepEqual(f.sent.at(-1), { realtimeInput: { audio: { data: "mic", mimeType: "audio/pcm;rate=16000" } } });
	const modelTurn = { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: "abc" } }] };
	f.receive({ serverContent: { modelTurn, outputTranscription: { text: "收到" } } });
	f.receive({ serverContent: { modelTurn, interrupted: true, inputTranscription: { text: "等等" } } });
	assert.deepEqual(f.heard, ["ready", `user:${text}`, "assistant:收到", "play:abc", "user:等等", "clear"]);
	f.relay("duplicate-after-interruption", text);
	assert.equal(f.requests.length, 1);
	const result = "全文".repeat(30000);
	f.result.resolve(result);
	await setImmediate();
	assert.deepEqual(f.sent.at(-1), {
		toolResponse: {
			functionResponses: [{ name: "ask_pi_roam_agent", id: "first", response: { result }, scheduling: "WHEN_IDLE" }],
		},
	});
});

it("refuses malformed requests and returns a generic tool error without dropping the call", async () => {
	const f = await fixture();
	f.receive({ setupComplete: {} });
	f.relay("invalid", {});
	f.relay("first", "確認");
	f.result.reject(new Error("private"));
	await setImmediate();
	assert.deepEqual(f.requests, [["first", "確認", "Pi"]]);
	assert.doesNotMatch(JSON.stringify(f.sent), /private/);
	assert.partialDeepStrictEqual(f.sent.at(-1), {
		toolResponse: { functionResponses: [{ id: "first", scheduling: "WHEN_IDLE" }] },
	});
	assert.match(JSON.stringify(f.sent.at(-1)), /error/);
	assert.equal(f.controller.signal.aborted, false);
});

it("sanitizes server failures and suppresses late relay replies and microphone frames after abort", async () => {
	const f = await fixture();
	f.receive({ setupComplete: {} });
	f.relay("first", "確認");
	f.receive({ error: { message: "private" } });
	assert.deepEqual(f.heard, ["ready", "Gemini Live request failed."]);
	f.result.resolve("late");
	f.mic("late");
	f.relay("late", "late");
	await setImmediate();
	assert.equal(f.sent.length, 1);
	assert.equal(f.requests.length, 1);
});

it("relays an unnumbered tool call once and preserves the absence of a provider ID", async () => {
	const f = await fixture();
	f.receive({ setupComplete: {} });
	const command = {
		toolCall: { functionCalls: [{ name: toolName, args: { message: "請幫我問 Pi", target: "Pi" } }] },
	};
	f.receive(command);
	f.receive(command);
	assert.equal(f.requests.length, 1);
	assert.equal(f.requests[0][1], "請幫我問 Pi");
	f.result.resolve("ok");
	await setImmediate();
	assert.deepEqual(f.sent.at(-1), {
		toolResponse: { functionResponses: [{ name: toolName, response: { result: "ok" }, scheduling: "WHEN_IDLE" }] },
	});
});
it("lets the owner pass reviewed speech when the model did not delegate, with no automatic or late duplicate", async () => {
	const f = await fixture();
	f.receive({ setupComplete: {} });
	const speak = (text: string) => f.receive({ serverContent: { inputTranscription: { text } } });
	speak("閒聊");
	f.receive({ serverContent: { turnComplete: true } });
	const old = f.offered();
	assert(old);
	speak("問 Pi，");
	speak("不要部署");
	await old.send();
	assert.equal(f.requests.length, 0);
	f.receive({ serverContent: { turnComplete: true } });
	const offer = f.offered();
	assert(offer);
	assert.equal(offer.text, "問 Pi，不要部署");
	const sent = offer.send();
	await offer.send();
	f.relay("late", "問 Pi，不要部署");
	assert.equal(f.requests.length, 1);
	assert.equal(f.requests[0][1], offer.text);
	assert.equal(f.requests[0].length, 2);
	assert.equal(f.offered(), undefined);
	f.result.resolve("Agent report");
	await sent;
	assert.match(JSON.stringify(f.sent.at(-1)), /Agent report/);
});
it("does not let a late tap on a preview duplicate an automatic handoff", async () => {
	const f = await fixture();
	f.receive({ setupComplete: {} });
	f.receive({ serverContent: { inputTranscription: { text: "進度呢？" }, turnComplete: true } });
	const offer = f.offered();
	assert(offer);
	f.relay("request", "請回覆進度。");
	await offer.send();
	assert.equal(f.requests.length, 1);
	assert.equal(f.offered(), undefined);
	f.result.resolve("ok");
	await setImmediate();
});

it("requires an explicit tool target and asks for clarification instead of guessing", async () => {
	const f = await fixture();
	f.receive({ setupComplete: {} });
	for (const args of [
		{ message: "確認" },
		{ message: "確認", target: "" },
		{ message: "確認", target: "  " },
		{ message: "確認", target: 42 },
	]) {
		f.receive({ toolCall: { functionCalls: [{ name: toolName, args }] } });
		assert.match(JSON.stringify(f.sent.at(-1)), /重問要傳給誰/);
	}
	assert.deepEqual(f.requests, []);
});

it("keeps the spoken recipient and allows the same question to another agent on a new utterance while waiting", async () => {
	const f = await fixture();
	f.receive({ setupComplete: {} });
	const message = "進度如何？不要部署。";
	const speak = (text: string) => f.receive({ serverContent: { inputTranscription: { text } } });
	speak("問狐狸進度，不要部署");
	f.relay("one", message, "狐狸");
	f.relay("extra", message, "小熊");
	speak("同樣也問 House");
	f.relay("duplicate", message, "狐狸");
	f.relay("two", message, "House");
	speak("再請他確認");
	f.relay("three", "請再確認。", "last");
	assert.deepEqual(f.requests, [
		["one", message, "狐狸"],
		["two", message, "House"],
		["three", "請再確認。", "last"],
	]);
	f.result.resolve("ok");
	await setImmediate();
});

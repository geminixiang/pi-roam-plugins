import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { Api, AssistantMessage, Message, Model } from "@earendil-works/pi-roam/v1/worker";
import { ACP_API, ALLOW_ALL, STEP_TOOL } from "../../provider/contract.ts";
import { AgentChat, type Pipe, type Step } from "../../acp/chat-client.ts";
import { pipeTo } from "../../acp/process-pipe.ts";
import { respond } from "../../provider/stream-response.ts";

const FAKE = fileURLToPath(new URL("../fixtures/fake-agent.ts", import.meta.url));
const model: Model<Api> = {
	id: "a",
	name: "A",
	api: ACP_API,
	provider: "acp-codex",
	baseUrl: "",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 1_000,
	maxTokens: 100,
};

let chat: AgentChat;
let steps: Map<string, Step>;
let messages: Message[];
let now = 1;
let mode = "";
const newChat = ({
	resume,
	activity = () => {},
	agent,
	initialMode = "",
}: {
	resume?: string | undefined;
	activity?: () => void;
	agent?: "codex";
	initialMode?: string;
} = {}) =>
	new AgentChat({
		folder: tmpdir(),
		activity,
		agent,
		resume,
		open: async () => pipeTo(process.execPath, [FAKE, initialMode], { cwd: tmpdir(), env: {} }),
	});
beforeEach(() => {
	chat = newChat();
	steps = new Map();
	messages = [];
	mode = "";
});
afterEach(() => chat.close());

const user = (content: string) => messages.push({ role: "user", content, timestamp: now++ });
async function ask(signal?: AbortSignal): Promise<AssistantMessage> {
	const answer = await respond(model, async () => ({
		chat,
		name: "codex",
		choice: { model: "b", effort: undefined, mode },
		messages: [...messages],
		signal,
		stepped: (step) => {
			steps.set(step.id, step);
		},
		learned: () => {},
	})).result();
	const kept = { ...answer, timestamp: now++ };
	if (answer.stopReason !== "aborted" && answer.stopReason !== "error") messages.push(kept);
	return kept;
}

async function run(answer: AssistantMessage): Promise<void> {
	for (const part of answer.content) {
		if (part.type !== "toolCall") continue;
		const step = steps.get(part.id);
		assert.ok(step);

		await step.settled(undefined);
		messages.push({
			role: "toolResult",
			toolCallId: part.id,
			toolName: STEP_TOOL,
			content: [{ type: "text", text: step.text }],
			isError: false,
			timestamp: now++,
		});
	}
}
const textOf = ({ content }: AssistantMessage) => content.map((part) => (part.type === "text" ? part.text : part.type));

it("answers as a model does, with the chosen model, and counts the turn", async () => {
	user("spend 0.5");
	const { stopReason, usage, responseId } = await ask();
	assert.deepEqual([stopReason, responseId, chat.options[0]?.value], ["stop", "codex/s1", "b"]);
	assert.deepEqual([usage.input, usage.cacheRead, usage.totalTokens, usage.cost.total], [10, 80, 900, 0.5]);
	user("spend 0.75");
	assert.equal((await ask()).usage.cost.total, 0.25);
});

it("shows steps taken at once as one round of calls, and goes on with the same turn", async () => {
	user("work");
	const first = await ask();
	assert.equal(first.stopReason, "toolUse");
	assert.deepEqual(textOf(first), ["thinking", "toolCall", "toolCall"]);
	await run(first);
	const second = await ask();
	assert.deepEqual([second.stopReason, textOf(second)], ["stop", ["Done."]]);
});

it("waits for a person before a step the agent asks about", async () => {
	user("edit");
	const first = await ask();
	const step = steps.get("t1");
	assert.deepEqual(
		step?.asks?.answers.map(({ id }) => id),
		["yes", "no"],
	);
	step?.asks?.answer("yes");
	await run(first);
	assert.deepEqual([step?.status, step?.changes.length], ["done", 1]);
	assert.equal((await ask()).stopReason, "stop");
});

it("answers yes by itself in the mode that allows everything, also for an agent without one of its own", async () => {
	mode = ALLOW_ALL;
	user("edit");
	const first = await ask();
	await run(first);
	assert.deepEqual([steps.get("t1")?.asks, steps.get("t1")?.status], [undefined, "done"]);
	assert.equal((await ask()).stopReason, "stop");
});

it("never grants a request from a stored blanket permission", async () => {
	chat = newChat({ agent: "codex" });
	mode = ALLOW_ALL;
	user("edit");
	assert.equal((await ask()).stopReason, "error");
	assert.equal(steps.size, 0);
});

it("consumes the final response after a refusal without prompting the agent again", async () => {
	const ended = Promise.withResolvers<void>();
	chat = newChat({
		activity: () => {
			if (!chat.working) ended.resolve();
		},
	});
	user("edit");
	const first = await ask();
	const step = steps.get("t1");
	assert.ok(step?.asks);
	step.asks.answer("no");
	await run(first);
	assert.equal(step.status, "failed");
	await ended.promise;
	const reply = await ask();
	assert.equal(reply.stopReason, "stop");
	assert.equal(chat.working, false);
	assert.match(textOf(reply).join(""), /permission request was denied/i);
	user("echo");
	assert.deepEqual(textOf(await ask()), ["echo"]);
});

it("explains a cancellation after a refusal without treating it as success", async () => {
	user("edit then cancel");
	const first = await ask();
	steps.get("t1")?.asks?.answer("no");
	await run(first);
	const reply = await ask();
	assert.equal(reply.stopReason, "aborted");
	assert.match(reply.errorMessage ?? "", /permission request was denied/i);
	user("late");
	assert.deepEqual(textOf(await ask()), ["Ready."]);
});

it("gives the agent what was said while it worked once its turn is over", async () => {
	user("work");
	await run(await ask());
	user("echo");
	assert.deepEqual(textOf(await ask()), ["Done.\n\necho"]);
});

it("stops, and answers the next message after it", async () => {
	user("slow");
	const stop = new AbortController();
	const started = Promise.withResolvers<void>();
	chat = newChat({
		activity: () => {
			if (chat.working) started.resolve();
		},
	});
	const answer = ask(stop.signal);
	await started.promise;
	stop.abort();
	assert.equal((await answer).stopReason, "aborted");
	assert.equal(chat.working, false);
	user("echo");
	assert.deepEqual(textOf(await ask()), ["echo"]);
});

it("stops the agent with a step Pi stopped", async () => {
	user("work");
	const answer = await ask();
	await steps.get("w1")?.stop();
	assert.equal(chat.working, false);
	assert.equal(answer.stopReason, "toolUse");
	user("echo");
	assert.deepEqual(textOf(await ask()), ["echo"]);
});

it("tells a new agent what others said before, without who sent it", async () => {
	user('<sender kind="person" id="x" name="Ann"/>\n\nhi');
	messages.push({
		role: "assistant",
		content: [{ type: "text", text: "Hello from Pi" }],
		api: "other",
		provider: "other",
		model: "m",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: now++,
	});
	user("go on");
	assert.deepEqual(textOf(await ask()), [
		"<conversation_so_far>\nPerson: hi\n\nAssistant: Hello from Pi\n</conversation_so_far>|go on",
	]);
});

it("goes on with its session after a restart, saying nothing twice", async () => {
	user("spend 1");
	const { responseId, timestamp } = await ask();
	chat.close();
	chat = newChat({ resume: responseId?.replace("codex/", "") });
	chat.heard = timestamp;
	user("echo");
	assert.deepEqual(textOf(await ask()), ["echo"]);
	assert.equal(chat.session, "s1");
});

it("stops retries structurally while preserving the connection diagnostic", async () => {
	user("die");
	const answer = await ask();
	assert.equal(answer.stopReason, "aborted");
	assert.match(answer.errorMessage ?? "", /Session: s1.*connection closed/i);
	assert.match(textOf(answer).join(""), /outcome unknown.*Check external changes/);
	assert.doesNotMatch(textOf(answer).join(""), /connection closed/i);
	assert.equal(chat.heard, 0);
	assert.match((await ask()).errorMessage ?? "", /send a new message/);
	user("echo");
	assert.deepEqual(textOf(await ask()), ["echo"]);
});

it("does not call an unfinished step successful after disconnect", async () => {
	user("die-with-step");
	await run(await ask());
	assert.equal(steps.get("unfinished")?.status, "failed");
	assert.equal((await ask()).stopReason, "aborted");
	assert.match((await ask()).errorMessage ?? "", /send a new message/);
});

for (const reason of ["refusal", "max_tokens", "max_turn_requests", "cancelled"])
	it(`keeps partial output, usage and ${reason} without reporting success`, async () => {
		user(reason);
		const answer = await ask();
		assert.equal(answer.stopReason, "aborted");
		assert.equal(answer.rawStopReason, reason);
		assert.equal(answer.usage.output, 1);
		assert.ok(answer.errorMessage?.includes(reason));
		assert.deepEqual(textOf(answer), [`Partial.\n\n${answer.errorMessage}`]);
		user("echo");
		assert.deepEqual(textOf(await ask()), ["echo"]);
	});

it("refuses permissions and closes the chat in plain mode", async () => {
	let closed = false;
	const plainChat = new AgentChat({
		folder: tmpdir(),
		open: async () => {
			const pipe = pipeTo(process.execPath, [FAKE], { cwd: tmpdir(), env: {} });
			return {
				...pipe,
				close: () => {
					closed = true;
					pipe.close();
				},
			};
		},
	});
	user("edit");
	const answer = await respond(model, async () => ({
		chat: plainChat,
		name: "codex",
		choice: { model: "b", effort: undefined, mode: "" },
		messages: [...messages],
		signal: undefined,
		stepped: () => {},
		plain: true,
		learned: () => {},
	})).result();
	assert.equal(answer.stopReason, "stop");
	assert.equal(closed, true);
});

it("namespaces step keys returned from stepped", async () => {
	user("work");
	const answer = await respond(model, async () => ({
		chat,
		name: "codex",
		choice: { model: "b", effort: undefined, mode: "" },
		messages: [...messages],
		signal: undefined,
		stepped: (step) => {
			const key = `conv-1:${step.id}`;
			steps.set(key, step);
			return key;
		},
		learned: () => {},
	})).result();
	assert.equal(answer.stopReason, "toolUse");
	const call = answer.content.find((part) => part.type === "toolCall");
	assert.equal(call?.type, "toolCall");
	assert.equal(call.id, "conv-1:w1");
	assert.equal(call.arguments.step, "conv-1:w1");
	await steps.get("conv-1:w1")?.stop();
});

it("does not start a turn when aborted during startup", async () => {
	const stop = new AbortController();
	const slowChat = new AgentChat({
		folder: tmpdir(),
		open: async () => {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return pipeTo(process.execPath, [FAKE], { cwd: tmpdir(), env: {} });
		},
	});
	user("echo");
	setTimeout(() => stop.abort(), 20);
	const answer = await respond(model, async () => ({
		chat: slowChat,
		name: "codex",
		choice: { model: "b", effort: undefined, mode: "" },
		messages: [...messages],
		signal: stop.signal,
		stepped: () => {},
		learned: () => {},
	})).result();
	assert.equal(answer.stopReason, "aborted");
	await new Promise((resolve) => setTimeout(resolve, 150));
	assert.equal(slowChat.working, false);
	slowChat.close();
});

it("does not double-count cumulative cost after reconnect", async () => {
	user("spend 1");
	const first = await ask();
	assert.equal(first.usage.cost.total, 1);
	chat.close();
	user("spend 1.5");
	const second = await ask();
	assert.equal(second.usage.cost.total, 0.5);
});

it("refuses a missing permission mode before sending the prompt", async () => {
	chat = newChat({ agent: "codex" });
	mode = "default";
	user("echo");
	assert.equal((await ask()).stopReason, "error");
});

it("does not substitute another model when the target lacks the requested one", async () => {
	chat = newChat({ agent: "codex" });
	await chat.start();
	await assert.rejects(chat.choose({ model: "absent", effort: undefined, mode: "" }), /model/);
});

it("keeps a worker busy throughout a permission decision", async () => {
	const changes: boolean[] = [];
	chat = newChat({
		activity: () => {
			changes.push(chat.working);
		},
	});
	user("edit");
	const first = await ask();
	assert.deepEqual(changes, [true]);
	const step = steps.get("t1");
	assert.ok(step?.asks);
	step.asks.answer("no");
	await run(first);
	await ask();
	assert.deepEqual(changes, [true, false]);
});

it("closes a late machine process when startup was cancelled", async () => {
	const opening = Promise.withResolvers<Pipe>();
	chat = new AgentChat({ folder: tmpdir(), open: () => opening.promise });
	const started = chat.start();
	chat.close();
	const pipe = pipeTo(process.execPath, [FAKE], { cwd: tmpdir(), env: {} });
	opening.resolve(pipe);
	await assert.rejects(started, /closed/);
	await pipe.ended;
});

it("drains a finished ACP turn even when Pi returns the step late", async () => {
	user("work");
	await run(await ask());
	for (let i = 0; i < 100 && chat.working; i++) await new Promise((resolve) => setTimeout(resolve, 10));
	assert.equal(chat.working, false);
	assert.ok(chat.peek());
	let prompted = false;
	const prompt = chat.prompt.bind(chat);
	chat.prompt = (content) => {
		prompted = true;
		prompt(content);
	};
	assert.deepEqual(textOf(await ask()), ["Done."]);
	assert.equal(prompted, false);
	assert.equal(chat.working, false);
});

it("only advances the cursor for completed prompts, not a failed delivery", async () => {
	user("echo");
	await ask();
	const heard = chat.heard;
	user("die");
	assert.equal((await ask()).stopReason, "aborted");
	assert.equal(chat.heard, heard);
	user("echo");
	assert.deepEqual(textOf(await ask()), ["echo"]);
});

it("does not count a queued steer as delivered when stopped", async () => {
	user("work");
	const first = await ask();
	await run(first);
	user("delayed");
	const sent = chat.sentThrough;
	const controller = new AbortController();
	const pending = ask(controller.signal);
	for (let i = 0; i < 50 && !chat.waiting; i++) await new Promise((resolve) => setTimeout(resolve, 1));
	assert.ok(chat.waiting);
	controller.abort();
	assert.equal((await pending).stopReason, "aborted");
	assert.equal(chat.waiting, undefined);
	assert.ok(chat.heard <= sent);
	user("echo");
	assert.deepEqual(textOf(await ask()), ["delayed|echo"]);
});

it("keeps a new message at the same timestamp as the last reply", async () => {
	user("echo");
	const first = await ask();
	chat.heard = first.timestamp;
	messages.push({ role: "user", content: "also", timestamp: first.timestamp });
	user("echo");
	assert.deepEqual(textOf(await ask()), ["also|echo"]);
});

it("reports failed tools during handoff without exporting their raw output", async () => {
	user("verify");
	messages.push({
		role: "toolResult",
		toolName: "check",
		toolCallId: "t",
		content: [{ type: "text", text: "sensitive" }],
		isError: true,
		timestamp: now++,
	});
	user("echo");
	const text = textOf(await ask()).join("");
	assert.match(text, /Tool check: failed/);
	assert.doesNotMatch(text, /sensitive/);
});

it("refuses an unsupported image instead of sending only the caption", async () => {
	messages.push({
		role: "user",
		content: [
			{ type: "text", text: "inspect" },
			{ type: "image", mimeType: "image/png", data: "AAAA" },
		],
		timestamp: now++,
	});
	const answer = await ask();
	assert.equal(answer.stopReason, "error");
	assert.match(answer.errorMessage ?? "", /cannot receive images/);
	assert.equal(chat.heard, 0);
});

it("requires a supported, confirmed remote mode before prompting", async () => {
	chat = newChat({ agent: "codex", initialMode: "locked" });
	await chat.start();
	for (const value of ["", "yolo", "absent", "default"]) {
		await assert.rejects(chat.choose({ model: "b", effort: undefined, mode: value }), /mode/);
		assert.throws(() => chat.prompt([{ type: "text", text: "echo" }]), /permission mode/);
	}
});

it("applies a new remote mode to a queued follow-up after the current prompt ends", async () => {
	chat = newChat({ agent: "codex", initialMode: "yolo" });
	mode = "default";
	user("work");
	await run(await ask());
	assert.equal(chat.options[1]?.value, "default");
	mode = "plan";
	user("mode");
	assert.deepEqual(textOf(await ask()), ["Done.\n\nplan"]);
});

it("keeps explicit native bypass modes available locally", async () => {
	chat = newChat({ initialMode: "default" });
	mode = "yolo";
	user("mode");
	assert.deepEqual(textOf(await ask()), ["yolo"]);
});

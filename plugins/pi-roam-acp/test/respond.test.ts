// Pi's chat asking a coding agent as it asks a model, against a stand-in agent.
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { Api, AssistantMessage, Message, Model } from "@earendil-works/pi-roam/v1/worker";
import { ACP_API, ALLOW_ALL, STEP_TOOL } from "../agent-contract.ts";
import { AgentChat, type Step } from "../bridge.ts";
import { pipeTo } from "../pipe.ts";
import { respond } from "../respond.ts";

const FAKE = fileURLToPath(new URL("fake-agent.mjs", import.meta.url));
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
const newChat = (resume?: string) =>
	new AgentChat({
		folder: tmpdir(),
		resume,
		open: async () => pipeTo(process.execPath, [FAKE], { cwd: tmpdir(), env: {} }),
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
		stepped: (step) => steps.set(step.id, step),
		learned: () => {},
	})).result();
	const kept = { ...answer, timestamp: now++ };
	if (answer.stopReason !== "aborted" && answer.stopReason !== "error") messages.push(kept);
	return kept;
}
/** Runs the calls of `answer` as Pi does. */
async function run(answer: AssistantMessage): Promise<void> {
	for (const part of answer.content) {
		if (part.type !== "toolCall") continue;
		const step = steps.get(part.id);
		assert.ok(step);
		// oxlint-disable-next-line no-await-in-loop -- one after the other.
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

it("gives the agent what was said while it worked once its turn is over", async () => {
	user("work");
	await run(await ask());
	user("echo");
	assert.deepEqual(textOf(await ask()), ["Done.\n\necho"]);
});

it("stops, and answers the next message after it", async () => {
	user("slow");
	const stop = new AbortController();
	setTimeout(() => stop.abort(), 300);
	assert.equal((await ask(stop.signal)).stopReason, "aborted");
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
	chat = newChat(responseId?.replace("codex/", ""));
	chat.heard = timestamp;
	user("echo");
	assert.deepEqual(textOf(await ask()), ["echo"]);
	assert.equal(chat.session, "s1");
});

it("says why when the agent fails", async () => {
	user("die");
	const { stopReason, errorMessage } = await ask();
	assert.equal(stopReason, "error");
	assert.ok(errorMessage);
});

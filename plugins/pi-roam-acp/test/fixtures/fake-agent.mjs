import { createInterface } from "node:readline";
const say = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const update = (sessionId, change) => say({ method: "session/update", params: { sessionId, update: change } });
let model = "a";
let mode = process.argv[2];
const options = () => [
	{
		id: "model",
		name: "Model",
		type: "select",
		currentValue: model,
		options: [
			{ value: "a", name: "A" },
			{ value: "b", name: "B" },
		],
	},
	...(mode
		? [
				{
					id: "mode",
					name: "Mode",
					type: "select",
					currentValue: mode,
					options: ["default", "plan", "yolo"].map((value) => ({ name: value, value })),
				},
			]
		: []),
];
const asked = new Map();
let stopped = false;
const answers = {
	initialize: () => ({ protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } } }),
	"session/new": () => ({ sessionId: "s1", configOptions: options() }),
	"session/resume": () => {
		model = "b";
		return { configOptions: options() };
	},
	"session/set_config_option": ({ configId, value }) => {
		if (configId === "model") model = value;
		if (configId === "mode" && mode !== "locked") mode = value;
		return { configOptions: options() };
	},
	"session/prompt": async ({ sessionId, prompt }) => {
		const { text } = prompt[0];
		stopped = false;
		if (text === "die") process.exit(1);
		if (["refusal", "max_tokens", "max_turn_requests", "cancelled"].includes(text)) {
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Partial." } });
			return { stopReason: text, usage: { inputTokens: 2, outputTokens: 1, totalTokens: 3 } };
		}
		if (text === "die-with-step") {
			update(sessionId, { sessionUpdate: "tool_call", toolCallId: "unfinished", title: "Writing" });
			await sleep(20);
			process.exit(1);
		}
		if (text === "work") {
			const think = { type: "text", text: "Look first." };
			update(sessionId, { sessionUpdate: "agent_thought_chunk", content: think });
			for (const id of ["w1", "w2"])
				update(sessionId, { sessionUpdate: "tool_call", toolCallId: id, title: `Read ${id}`, kind: "read" });
			await sleep(20);
			for (const id of ["w1", "w2"])
				update(sessionId, {
					sessionUpdate: "tool_call_update",
					toolCallId: id,
					status: "completed",
					content: [{ type: "content", content: { type: "text", text: `out ${id}` } }],
				});
			await sleep(100);
			if (stopped) return { stopReason: "cancelled" };
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done." } });
			return { stopReason: "end_turn" };
		}
		if (text === "mode") {
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: mode } });
			return { stopReason: "end_turn" };
		}
		if (text === "late") {
			update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "failed" });
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Ready." } });
			return { stopReason: "end_turn" };
		}
		if (text === "echo" || prompt.length > 1) {
			const heard = prompt.map((part) => part.text).join("|");
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: heard } });
			return { stopReason: "end_turn" };
		}
		if (text.startsWith("spend")) {
			const amount = Number(text.split(" ")[1]);
			update(sessionId, {
				sessionUpdate: "usage_update",
				used: 900,
				size: 1000,
				cost: { amount, currency: "USD" },
			});
			const usage = {
				inputTokens: 10,
				cachedReadTokens: 80,
				cachedWriteTokens: 10,
				outputTokens: 5,
				totalTokens: 105,
			};
			return { stopReason: "end_turn", usage };
		}
		if (text === "edit" || text === "edit then cancel") {
			const toolCall = { toolCallId: "t1", title: "Edit a.txt" };
			update(sessionId, { sessionUpdate: "tool_call", ...toolCall, status: "pending" });
			const { outcome } = await new Promise((resolve) => {
				asked.set("ask", resolve);
				say({
					id: "ask",
					method: "session/request_permission",
					params: {
						sessionId,
						toolCall,
						options: [
							{ optionId: "yes", name: "Yes", kind: "allow_once" },
							{ optionId: "no", name: "No", kind: "reject_once" },
						],
					},
				});
			});
			const done = outcome.optionId === "yes";
			update(sessionId, {
				sessionUpdate: "tool_call_update",
				toolCallId: "t1",
				status: done ? "completed" : "failed",
				content: [{ type: "diff", path: "a.txt", oldText: "x", newText: "y" }],
			});
			return { stopReason: text === "edit then cancel" ? "cancelled" : "end_turn" };
		}
		for (const word of ["Hello", " from", " the", " agent"]) {
			await sleep(text === "slow" ? 150 : 5);
			if (stopped) return { stopReason: "cancelled" };
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: word } });
		}
		return { stopReason: "end_turn" };
	},
};
createInterface({ input: process.stdin }).on("line", async (line) => {
	const { id, method, params, result } = JSON.parse(line);
	if (method === undefined) return asked.get(id)?.(result);
	if (method === "session/cancel") stopped = true;
	const answer = answers[method];
	if (id !== undefined && answer !== undefined) say({ id, result: await answer(params) });
});

import { createInterface } from "node:readline";
const say = (message: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const update = (sessionId: string, change: object) =>
	say({ method: "session/update", params: { sessionId, update: change } });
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
type Permission = { outcome: { optionId?: string } };
type Config = { configId: string; value: string };
type Prompt = { sessionId: string; prompt: [{ text: string }, ...{ text?: string }[]] };
type Packet = { id?: string | number } & (
	| { method?: undefined; id: string | number; result: Permission }
	| { method: "initialize" | "session/new" | "session/resume" | "session/cancel" }
	| { method: "session/set_config_option"; params: Config }
	| { method: "session/prompt"; params: Prompt }
);
const asked = new Map<string | number, (result: Permission) => void>();
let stopped = false;
const answers = {
	initialize: () => ({ protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } } }),
	"session/new": () => ({ sessionId: "s1", configOptions: options() }),
	"session/resume": () => {
		model = "b";
		return { configOptions: options() };
	},
	"session/set_config_option": ({ configId, value }: Config) => {
		if (configId === "model") model = value;
		if (configId === "mode" && mode !== "locked") mode = value;
		return { configOptions: options() };
	},
	"session/prompt": async ({ sessionId, prompt }: Prompt) => {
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
			const { outcome } = await new Promise<Permission>((resolve) => {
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
	const packet: Packet = JSON.parse(line);
	const { id, method } = packet;
	if (method === undefined) return asked.get(packet.id)?.(packet.result);
	if (method === "session/cancel") stopped = true;
	if (id === undefined) return;
	switch (method) {
		case "initialize":
		case "session/new":
		case "session/resume":
			say({ id, result: answers[method]() });
			break;
		case "session/set_config_option":
			say({ id, result: answers[method](packet.params) });
			break;
		case "session/prompt":
			say({ id, result: await answers[method](packet.params) });
	}
});

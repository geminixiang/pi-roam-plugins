import { appendFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline";
type Request = { id?: string | number } & (
	| { method: "initialize" | "session/new" | "session/resume"; params?: unknown }
	| { method: "session/set_config_option"; params: { configId: string; value: string } }
	| { method: "session/prompt"; params: { sessionId: string; prompt: { text?: string }[] } }
);
const file = process.argv[2];
if (file === undefined) throw new Error("Missing log path");
const send = (data: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...data })}\n`);
let effort = "medium";
const options = () => ({
	configOptions: [
		{
			id: "effort",
			type: "select",
			name: "Effort",
			currentValue: effort,
			options: ["low", "medium", "high"].map((value) => ({ name: value, value })),
		},
	],
});
createInterface({ input: process.stdin }).on("line", (line) => {
	const { id, method, params }: Request = JSON.parse(line);
	const reply = (result: object) => send({ id, result });
	switch (method) {
		case "initialize":
			return reply({ protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } } });
		case "session/new":
			return reply({ sessionId: "local", ...options() });
		case "session/resume":
			return reply(options());
		case "session/set_config_option":
			if (params.configId === "effort") effort = params.value;
			return reply(options());
		case "session/prompt": {
			const first = !existsSync(file);
			const lost = params.prompt.some((part) => part.text?.includes("disconnect"));
			appendFileSync(file, `${effort}${!first && lost ? ":replayed" : ""}\n`);
			if (first && lost) process.exit(1);
			send({
				method: "session/update",
				params: {
					sessionId: params.sessionId,
					update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `received ${effort}` } },
				},
			});
			return reply({ stopReason: "end_turn", usage: { inputTokens: 12, outputTokens: 2, totalTokens: 14 } });
		}
		default:
			if (id !== undefined) reply({});
	}
});

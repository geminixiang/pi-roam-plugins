import { createInterface } from "node:readline";
const say = (packet: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...packet })}\n`);
const mode = process.argv[2];
const agentCapabilities = {
	loadSession: mode === "load" || mode === "both",
	sessionCapabilities: mode === "both" || mode === "resume" ? { resume: {} } : {},
};
function message(sessionId: string, text: string) {
	say({
		method: "session/update",
		params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } },
	});
}
let resumed = false;
createInterface({ input: process.stdin }).on("line", (line) => {
	const { id, method, params }: { id: string | number; method: string; params: { sessionId: string } } =
		JSON.parse(line);
	const reply = (result: object) => say({ id, result });
	switch (method) {
		case "initialize":
			return reply({ protocolVersion: 1, agentCapabilities });
		case "session/new":
			return reply({ sessionId: "fresh" });
		case "session/resume":
			resumed = true;
			return say({ id, error: { code: -32000, message: "missing session" } });
		case "session/load":
			if (mode === "both" && !resumed) process.exit(1);
			message(params.sessionId, "old");
			return reply({});
		case "session/prompt":
			message(params.sessionId, `live:${params.sessionId}`);
			return reply({ stopReason: "end_turn" });
		default:
			process.exit(1);
	}
});

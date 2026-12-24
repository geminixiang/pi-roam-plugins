// The agents' tools: Pi hands work to a coding agent, waits for it, and reads what it did. The server checks each call as
// a person's (Work on This device). A permission the agent asks for is answered here only when a person said so.
import {
	agentTool,
	defineFacet,
	int,
	obj,
	opt,
	str,
	until,
	Workspace,
	WorkspaceId,
	arr,
	bool,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { serveAgentsHere } from "./agent-worker.ts";
import { AGENT_TITLES } from "./agents.ts";
import { AcpSessionId, AcpSessionKind, AgentName, Ask, Item, type Live } from "./contract.ts";

const FROM = `\`session\` from ${agentTool(Workspace.name, "things")} or a start's answer`;

export default defineFacet((host, self) => {
	serveAgentsHere(host, self);
	thingTools(self, AcpSessionKind, {
		description: "Coding agents: hand work to Claude Code, Codex or Antigravity running in a folder of This device.",
		instructions: [
			"start makes a session with its first message; send adds one. Both answer at once: the agent works on by itself.",
			"wait answers when it is done or asks for something (`asks`), or after `seconds`: call it again while `working`.",
			"An ask is the agent wanting to edit or run something. Put it to the person, then answer with their choice; never decide it yourself.",
		].join("\n"),
		tools: ({ here }) => [start(here), send(), wait(), answer(), stop()],
	});
});

function start(here: SessionObjects["here"]) {
	return defineTool({
		name: "start",
		description: `Starts a coding agent in \`folder\` (a full path on This device) with \`message\`, in your session or a place (${WORKSPACE_FROM}). Answers \`{ session }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			agent: AgentName,
			folder: str({ min: 1, max: 4_000 }),
			message: str({ min: 1, max: 200_000 }),
			name: opt(str({ min: 1, max: 200 })),
		}),
		structuredOutputSchema: obj({ session: AcpSessionId }),
		execute: async ({ workspace, name, ...input }, _api, context) => {
			const called = name ?? `${AGENT_TITLES[input.agent]} · ${input.folder.split("/").at(-1)}`;
			return answered({
				session: await chord(
					(ctx) => makeAsAgents(here, workspace, AcpSessionKind, { name: called, input }, ctx),
					context,
				),
			});
		},
	});
}

function send() {
	return defineTool({
		name: "send",
		description: `Sends a message to a coding agent that is resting (${FROM}).`,
		parameters: obj({ session: AcpSessionId, message: str({ min: 1, max: 200_000 }) }),
		structuredOutputSchema: obj({ sent: bool() }),
		execute: async ({ session, message }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(AcpSessionKind, session, "operate", ctx)).send({ text: message }, ctx),
				context,
			);
			return answered({ sent: true });
		},
	});
}

const settled = ({ state }: Live) => state === "resting" || state === "asking";

function wait() {
	return defineTool({
		name: "wait",
		description: `Waits until a coding agent rests or asks, at most \`seconds\` (60 when left out; ${FROM}). Answers whether it is still \`working\`, its \`asks\`, its last \`error\`, and its newest \`items\`, the oldest first.`,
		parameters: obj({ session: AcpSessionId, seconds: opt(int({ min: 1, max: 600 })) }),
		structuredOutputSchema: obj({ working: bool(), asks: arr(Ask), error: str(), items: arr(Item) }),
		replay: "safe",
		execute: async ({ session, seconds }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const ref = await getThingWith(AcpSessionKind, session, "read", ctx);
					await Promise.race([
						until(ref.live, settled, ctx),
						new Promise((resolve) => setTimeout(resolve, (seconds ?? 60) * 1_000)),
					]);
					const live = ref.live.value;
					const { rows } = await until(ref.items, () => true, ctx);
					const known = new Set(live.items.map(({ seq }) => seq));
					const all = [...rows.filter(({ seq }) => !known.has(seq)).toReversed(), ...live.items];
					return { working: !settled(live), asks: live.asks, error: live.error, items: all.slice(-20) };
				}, context),
			),
	});
}

function answer() {
	return defineTool({
		name: "answer",
		description: `Answers a coding agent's ask with the person's choice: \`ask\` and one of its \`answers\` ids, both from wait (${FROM}).`,
		parameters: obj({ session: AcpSessionId, ask: str({ max: 200 }), answer: str({ max: 200 }) }),
		structuredOutputSchema: obj({ answered: bool() }),
		execute: async ({ session, ...choice }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(AcpSessionKind, session, "operate", ctx)).answer(choice, ctx),
				context,
			);
			return answered({ answered: true });
		},
	});
}

function stop() {
	return defineTool({
		name: "stop",
		description: `Stops what a coding agent is doing (${FROM}).`,
		parameters: obj({ session: AcpSessionId }),
		structuredOutputSchema: obj({ stopped: bool() }),
		execute: async ({ session }, _api, context) => {
			await chord(async (ctx) => (await getThingWith(AcpSessionKind, session, "operate", ctx)).stop(ctx), context);
			return answered({ stopped: true });
		},
	});
}

// A coding agent's session (`geminixiang.acp.session`): Claude Code, Codex or Antigravity at work in a folder of This
// device, spoken to over the Agent Client Protocol. The agent is the program installed there, with its own login and
// tools. Data only: every facet imports it.
import {
	arr,
	bool,
	editor,
	EpochMs,
	type IdOf,
	int,
	listOf,
	method,
	num,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { acpPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** The agents this plugin can run. */
export const AgentName = oneOf("claude", "codex", "antigravity");
export type AgentName = Static<typeof AgentName>;

/** A file a tool changed: `before` and `after` are the parts that differ, as the agent reported them. */
export const FileChange = obj({ path: str(), before: str(), after: str() });
export type FileChange = Static<typeof FileChange>;

/** One row of the transcript. `seq` orders a session's rows; a tool's `title` says what it does. */
export const Item = obj({
	seq: int({ min: 0 }),
	kind: oneOf("user", "agent", "thought", "tool", "error"),
	text: str(),
	title: str(),
	status: oneOf("running", "done", "failed"),
	changes: arr(FileChange),
	at: EpochMs,
});
export type Item = Static<typeof Item>;

/** What the agent asks before it goes on: a permission, with the agent's own answers. */
export const Ask = obj({
	id: str(),
	title: str(),
	detail: str(),
	changes: arr(FileChange),
	answers: arr(obj({ id: str(), name: str(), allows: bool() })),
});
export type Ask = Static<typeof Ask>;

/** A setting the agent offers (its model, its mode, how hard it thinks) and the choices it has. */
export const Option = obj({
	id: str(),
	name: str(),
	value: str(),
	choices: arr(obj({ value: str(), name: str() })),
});
export type Option = Static<typeof Option>;

/** What a session is doing now. Kept in memory: rows join the stored list (`items`) once they are finished. */
export const Live = obj({
	state: oneOf("resting", "starting", "working", "asking"),
	error: str(),
	items: arr(Item),
	asks: arr(Ask),
	options: arr(Option),
	used: num(),
	size: num(),
});
export type Live = Static<typeof Live>;

export const RESTING: Live = { state: "resting", error: "", items: [], asks: [], options: [], used: 0, size: 0 };

/** What a make takes: the agent, its folder on This device, and a first message to start it with. */
export const AcpSessionInput = obj({
	agent: AgentName,
	folder: str({ min: 1, max: 4_000 }),
	message: opt(str({ max: 200_000 })),
});
export type AcpSessionInput = Static<typeof AcpSessionInput>;

export const SessionView = acpPlugin.view("session");

export const AcpSessionKind = acpPlugin.thing("session", {
	version: 1,
	make: { atLeast: editor },
	state: { agent: AgentName, folder: str(), items: listOf(Item), live: Live },
	methods: {
		/** Sends a message. Answers once the agent has it; the work goes on whoever is watching. */
		send: method(obj({ text: str({ min: 1, max: 200_000 }) })),
		/** Stops the work under way. */
		stop: method(),
		/** Answers an ask with one of its answers. */
		answer: method(obj({ ask: str({ max: 200 }), answer: str({ max: 200 }) })),
		/** Sets one of the agent's options. */
		setOption: method(obj({ option: str({ max: 200 }), value: str({ max: 500 }) })),
		/** Loads earlier items into `items`. */
		more: method(),
		/** Starts the agent when it isn't running, so its options show. */
		wake: method(),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["agent", "folder", "items", "more", "live"],
			atLeast: viewer,
		},
		// Stopping is safe for anyone taking part; the rest runs programs, so the server also checks This device.
		operate: {
			label: messages.message("tickOperate"),
			gives: ["read", "send", "stop", "answer", "setOption", "wake"],
			atLeast: participant,
		},
	},
	input: AcpSessionInput,
});

export type AcpSessionId = IdOf<typeof AcpSessionKind>;
export const AcpSessionId = str<AcpSessionId>();

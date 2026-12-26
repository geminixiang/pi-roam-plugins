import {
	arr,
	bool,
	Caller,
	editor,
	EpochMs,
	type IdOf,
	int,
	listOf,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentName, FileChange, NO_USAGE, Option, ToolKind, Usage } from "../acp/types.ts";
import { messages } from "../i18n/messages.ts";
import { acpPlugin } from "../plugin.ts";

export const Sender = obj({ by: Caller, name: str() });
export type Sender = Static<typeof Sender>;

export const Item = obj({
	seq: int({ min: 0 }),
	kind: oneOf("user", "agent", "thought", "tool", "error"),
	text: str(),
	title: str(),
	status: oneOf("running", "done", "failed"),
	changes: arr(FileChange),
	at: EpochMs,
	from: opt(Sender),
	tool: opt(ToolKind),
});
export type Item = Static<typeof Item>;

export const Ask = obj({
	id: str(),
	title: str(),
	detail: str(),
	changes: arr(FileChange),
	answers: arr(obj({ id: str(), name: str(), allows: bool() })),
});
export type Ask = Static<typeof Ask>;

export const Live = obj({
	state: oneOf("resting", "starting", "working", "asking"),
	error: str(),
	items: arr(Item),
	asks: arr(Ask),
	options: arr(Option),
	usage: Usage,
});
export type Live = Static<typeof Live>;

export const RESTING: Live = { state: "resting", error: "", items: [], asks: [], options: [], usage: NO_USAGE };

export const AcpSessionInput = obj({
	agent: AgentName,
	folder: str({ min: 1, max: 4_000 }),
	message: opt(str({ max: 200_000 })),
});
export type AcpSessionInput = Static<typeof AcpSessionInput>;

export const SessionView = acpPlugin.view("session");

export const AcpSessionV2 = acpPlugin.thing("session", {
	version: 2,
	make: { atLeast: editor, for: "agents" },
	state: { agent: AgentName, folder: str(), items: listOf(Item), live: Live },
	methods: {
		send: method(obj({ text: str({ min: 1, max: 200_000 }) })),
		stop: method(),
		answer: method(obj({ ask: str({ max: 200 }), answer: str({ max: 200 }) })),
		setOption: method(obj({ option: str({ max: 200 }), value: str({ max: 500 }) })),
		more: method(),
		wake: method(),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["agent", "folder", "items", "more", "live"],
			atLeast: viewer,
		},
		operate: {
			label: messages.message("tickOperate"),
			gives: ["read", "send", "stop", "answer", "setOption", "wake"],
			atLeast: participant,
		},
	},
	input: AcpSessionInput,
});

const ActivityState = obj({ state: oneOf("running", "asking", "failed", "succeeded"), at: int(), archived: bool() });
export const AcpSessionKind = AcpSessionV2.evolve((edit) =>
	edit
		.addState("activity", ActivityState)
		.addMethod("archiveActivity", obj({ archived: bool() }), nul())
		.changeTick("read", { gives: ["agent", "folder", "items", "more", "live", "activity"] })
		.changeTick("operate", { gives: ["read", "send", "stop", "answer", "setOption", "wake", "archiveActivity"] }),
);
export type AcpSessionId = IdOf<typeof AcpSessionKind>;
export const AcpSessionId = str<AcpSessionId>();

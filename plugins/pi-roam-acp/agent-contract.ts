// A coding agent as a model provider: Claude Code, Codex or Antigravity in the model picker of Pi's own chat, with the
// agent's own models. Data only: every facet imports it.
import {
	arr,
	bool,
	editor,
	EpochMs,
	type IdOf,
	method,
	num,
	obj,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { AgentName, FileChange, ToolKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { acpPlugin } from "./plugin.ts";

const Choice = obj({ value: str(), name: str() });

/** The mode every agent has here, beside its own: it never asks. */
export const ALLOW_ALL = "allow-all";
/** Agents' own modes that never ask: what `ALLOW_ALL` sets where there is one, so they aren't offered beside it. */
export const NEVER_ASK: readonly string[] = ["bypassPermissions", "agent-full-access", "yolo"];

/** What an agent offered when it was last asked, and how it works here. */
export const AgentSetup = obj({
	agent: AgentName,
	/** Its models; `size`: how many tokens fit, once it said so. */
	models: arr(obj({ value: str(), name: str(), size: opt(num()) })),
	/** How hard it can think, by its own names. */
	efforts: arr(Choice),
	/** How much it asks before it acts, by its own names; `mode` is the one to work with, `ALLOW_ALL` or one of them. */
	modes: arr(Choice),
	mode: str(),
	askedAt: EpochMs,
});
export type AgentSetup = Static<typeof AgentSetup>;

export const CodingAgentKind = acpPlugin.thing("agent", {
	implements: ModelProvider,
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { agent: AgentName, modes: arr(Choice), mode: str() },
	methods: {
		setMode: method(obj({ mode: str({ max: 200 }) })),
		/** A session's worker tells how many tokens a model takes, which agents say only once they work. */
		learned: method(obj({ model: str({ max: 500 }), size: num() })),
	},
	ticks: {
		configure: { label: messages.message("tickConfigure"), gives: ["setMode"], for: "people" },
		report: { label: messages.message("tickReport"), gives: ["learned"], for: "agents", atLeast: viewer },
	},
	input: obj({ agent: AgentName }),
});
export type CodingAgentId = IdOf<typeof CodingAgentKind>;
export const CodingAgentId = str<CodingAgentId>();

/** The API of the agents' models, as pi-ai names one. */
export const ACP_API = "agent-client-protocol";
// Cast: this plugin's own provider id.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
export const providerTypeOf = (agent: AgentName) => `acp-${agent}` as ProviderTypeId;

/** What a request carries from the server to the session's worker: how to start the agent, and its mode. */
export const LAUNCH = "ACP_LAUNCH";
export const Launch = obj({ thing: str(), argv: arr(str()), env: str(), mode: str() });

/** The tool each step of an agent shows as. */
export const STEP_TOOL = "coding_agent_step";
export const StepArgs = obj({ step: str(), title: str(), kind: ToolKind });
export type StepArgs = Static<typeof StepArgs>;
export const StepDetails = obj({ changes: arr(FileChange) });

/** An agent asks before it edits or runs something. A person in the session answers; the first answer counts. */
export const PermissionRequest = acpPlugin.request("permission", {
	version: 1,
	input: obj({
		agent: AgentName,
		title: str({ max: 2_000 }),
		detail: str({ max: 20_000 }),
		changes: arr(FileChange),
		answers: arr(obj({ id: str(), name: str(), allows: bool() })),
	}),
	answer: obj({ choice: str({ max: 200 }) }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	// The step that waits learns the answer itself: no turn of its own.
	notice: false,
	title: messages.message("wantsTo"),
	describe: ({ title }) => title,
});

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
import { AgentName, FileChange, ToolKind } from "../acp/types.ts";
import { messages } from "../i18n/messages.ts";
import { acpPlugin } from "../plugin.ts";

const Choice = obj({ value: str(), name: str() });

export const ALLOW_ALL = "allow-all";

export const NEVER_ASK: readonly string[] = [
	ALLOW_ALL,
	"bypassPermissions",
	"agent-full-access",
	"yolo",
	"never-ask",
	"full-access",
	"bypass-permissions",
	"auto-approve",
];

export const DEFAULT_MODE: Readonly<Record<AgentName, string>> = {
	claude: "default",
	codex: "read-only",
	antigravity: "default",
};
export function remoteMode(agent: AgentName, mode: string) {
	return NEVER_ASK.includes(mode) || !mode ? DEFAULT_MODE[agent] : mode;
}

export const AgentSetup = obj({
	agent: AgentName,

	models: arr(obj({ value: str(), name: str(), size: opt(num()) })),

	efforts: arr(Choice),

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

export const ACP_API = "agent-client-protocol";

export const providerTypeOf = (agent: string) => `acp-${agent}` as ProviderTypeId;

export const LAUNCH = "ACP_LAUNCH";
export const Launch = obj({ thing: str(), device: str(), agent: AgentName, mode: str() });

export const STEP_TOOL = "coding_agent_step";
export const StepArgs = obj({ step: str(), title: str(), kind: ToolKind });
export type StepArgs = Static<typeof StepArgs>;
export const StepDetails = obj({ changes: arr(FileChange) });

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

	notice: false,
	title: messages.message("wantsTo"),
	describe: ({ title }) => title,
});

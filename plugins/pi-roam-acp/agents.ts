// The agents' names, for people. Imported by the page too: nothing of the server's here.
import type { AgentName } from "./contract.ts";

export const AGENT_TITLES: Readonly<Record<AgentName, string>> = {
	claude: "Claude Code",
	codex: "Codex",
	antigravity: "Antigravity",
};

export const AGENT_NAMES: readonly AgentName[] = ["claude", "codex", "antigravity"];

/** The command each is installed as. */
export const COMMANDS: Readonly<Record<AgentName, string>> = { claude: "claude", codex: "codex", antigravity: "agy" };

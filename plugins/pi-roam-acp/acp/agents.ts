import type { AgentName } from "./types.ts";

export const AGENT_TITLES: Readonly<Record<AgentName, string>> = {
	claude: "Claude Code",
	codex: "Codex",
	antigravity: "Antigravity",
};

export const AGENT_NAMES: readonly AgentName[] = ["claude", "codex", "antigravity"];

export const COMMANDS: Readonly<Record<AgentName, string>> = { claude: "claude", codex: "codex", antigravity: "agy" };

import { arr, num, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";

export const AgentName = oneOf("claude", "codex", "antigravity");
export type AgentName = Static<typeof AgentName>;

export const FileChange = obj({ path: str(), before: str(), after: str() });
export type FileChange = Static<typeof FileChange>;

export const ToolKind = oneOf("read", "edit", "run", "search", "other");
export type ToolKind = Static<typeof ToolKind>;

export const Option = obj({
	id: str(),
	name: str(),
	value: str(),
	choices: arr(obj({ value: str(), name: str() })),
});
export type Option = Static<typeof Option>;

export const Tokens = obj({ input: num(), read: num(), written: num(), output: num() });
export type Tokens = Static<typeof Tokens>;

export const Usage = obj({
	used: num(),
	size: num(),
	last: Tokens,
	total: Tokens,
	cost: opt(num()),
	lastCost: opt(num()),
});
export type Usage = Static<typeof Usage>;

const NO_TOKENS: Tokens = { input: 0, read: 0, written: 0, output: 0 };
export const NO_USAGE: Usage = { used: 0, size: 0, last: NO_TOKENS, total: NO_TOKENS };

import { arr, bool, int, obj, Server, str, type Static } from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";
export const RuleInfo = obj({
	id: str(),
	session: str(),
	room: str(),
	trusted: bool(),
	sender: str(),
	keyword: str(),
	mention: bool(),
	quiet: bool(),
	paused: bool(),
	issue: bool(),
	pending: int(),
	failed: bool(),
});
export type RuleInfo = Static<typeof RuleInfo>;
export const AgentRules = matrix.remote("agent-rules", {
	version: 1,
	params: { session: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { rules: arr(RuleInfo) },
	methods: {},
});

import { arr, bool, int, obj, oneOf, Server, str, type Static } from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";
const link = oneOf("checking", "online", "offline", "unknown");
export const Health = obj({
	matrix: link,
	slack: link,
	workspace: str(),
	rooms: int(),
	trusted: bool(),
	checked: int(),
});
export type Health = Static<typeof Health>;
export const initial: Health = {
	matrix: "checking",
	slack: "checking",
	workspace: "",
	rooms: 0,
	trusted: false,
	checked: 0,
};
export const Traffic = obj({
	received: int(),
	bridged: int(),
	agents: arr(
		obj({
			session: str(),
			rules: int(),
			mentions: int(),
			quiet: int(),
			pending: int(),
			failed: int(),
			paused: bool(),
			issue: bool(),
			sent: int(),
			reviewed: int(),
		}),
	),
});
export type Traffic = Static<typeof Traffic>;
export const Flow = matrix.remote("flow", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { health: Health, traffic: Traffic },
	methods: {},
});

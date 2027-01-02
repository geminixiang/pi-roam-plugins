import { bool, int, method, nul, obj, oneOf, Server, str, type Static } from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";
export const SourceView = obj({
	enabled: bool(),
	room: str(),
	phase: oneOf("off", "starting", "waiting", "sending", "error", "stopping"),
	last: int(),
	error: str(),
});
export type SourceView = Static<typeof SourceView>;
export const GitHubSource = matrix.remote("github-source", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { view: SourceView },
	methods: { change: method(obj({ enabled: bool() }), nul()) },
});

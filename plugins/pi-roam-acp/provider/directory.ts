import { arr, method, obj, oneOf, Server, str, type Static } from "@earendil-works/pi-roam/v1";
import { acpPlugin } from "../plugin.ts";
const item = obj({
	id: str(),
	label: str(),
	version: str(),
	state: oneOf("installed", "install", "manual"),
	source: str(),
	url: str(),
});
export type Entry = Static<typeof item>;
export const AgentDirectory = acpPlugin.remote("directory", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { list: method(obj({}), arr(item)) },
});

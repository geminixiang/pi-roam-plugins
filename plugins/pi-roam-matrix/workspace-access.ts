import { arr, bool, method, obj, Server, str, type Static } from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";

const view = obj({ selected: str(), accounts: arr(obj({ login: str(), name: str() })), status: str() });
export type WorkspaceAccessView = Static<typeof view>;

export const WorkspaceAccess = matrix.remote("workspace-access", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		inspect: method(obj({}), view),
		change: method(obj({ login: str(), enable: bool() }), view),
	},
});

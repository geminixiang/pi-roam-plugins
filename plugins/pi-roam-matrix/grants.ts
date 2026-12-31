import { arr, bool, method, obj, Server, str, type Static } from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";

export const grantFields = { id: str(), account: str(), room: str(), label: str(), session: str(), allowWake: bool() };
const grant = obj(grantFields);
export type Grant = Static<typeof grant>;
const view = obj({ account: str(), grants: arr(grant), status: str() });
export type GrantView = Static<typeof view>;

export const Grants = matrix.remote("room-grants", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		inspect: method(obj({ user: str() }), view),
		allow: method(obj(grantFields), view),
		revoke: method(obj({ account: str(), id: str() }), view),
	},
});

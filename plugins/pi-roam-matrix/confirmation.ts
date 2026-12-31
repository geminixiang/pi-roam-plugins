import { bool, method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";
import { Subscribe } from "./subscriptions.ts";
export const Confirm = matrix.remote("confirm-follow", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		follow: method(
			obj({ session: str(), conversation: str(), filters: Subscribe, user: str(), label: str(), invited: bool() }),
			obj({ ok: bool(), status: str() }),
		),
	},
});

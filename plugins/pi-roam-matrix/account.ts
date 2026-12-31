import { admin, arr, bool, evolve, method, obj, oneOf, Server, str, type Static } from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";
import { messages as ui } from "./messages.ts";
export const AccountKind = matrix.thing("account", {
	version: 1,
	seed: { name: "Matrix", input: {} },
	input: obj({}),
	ticks: { manage: { label: ui.message("manage"), atLeast: admin, for: "people", gives: [] } },
});
const reply = obj({ status: str(), user: str(), rooms: arr(obj({ id: str(), name: str() })), lines: arr(str()) });
export type Reply = Static<typeof reply>;
const AccountV1 = matrix.remote("account-access", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		login: method(
			obj({ mode: oneOf("create", "login"), name: str({ min: 1, max: 60 }), password: str({ min: 1, max: 512 }) }),
			reply,
		),
		inspect: method(obj({ room: str({ max: 512 }) }), reply),
		logout: method(obj({}), reply),
	},
});

const request = obj({ room: str({ max: 512 }), user: str(), name: str() });
const invite = obj({ id: str(), name: str(), space: bool() });
const report = obj({ account: reply, invites: arr(invite) });
export type Invite = Static<typeof invite>;
export const Account = evolve(AccountV1, (edit) =>
	edit.addMethod("rooms", obj({ room: str({ max: 512 }) }), report).addMethod("accept", request, report),
);

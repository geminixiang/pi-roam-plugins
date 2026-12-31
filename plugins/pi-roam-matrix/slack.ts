import { arr, opt, bool, method, obj, oneOf, Server, str, type Static } from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";
const request = obj({
	action: oneOf("status", "start", "submit", "cancel"),
	consent: opt(bool()),
	step: str({ max: 100 }),
	value: str({ max: 512 }),
});
const reply = obj({
	step: str(),
	status: str(),
	options: arr(str()),
	accounts: arr(obj({ name: str(), state: str() })),
});
export type SlackRequest = Static<typeof request>;
export type SlackReply = Static<typeof reply>;
export const Slack = matrix.remote("slack-access", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { change: method(request, reply) },
});

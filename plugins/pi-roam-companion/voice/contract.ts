import { arr, method, obj, oneOf, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { companionPlugin } from "../plugin.ts";
const vendor = oneOf("gemini", "openai", "grok", "qwen");
export const Voice = companionPlugin.remote("voice", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		status: method(obj({}), arr(vendor)),
		save: method(obj({ vendor, key: str(), workspace: str() }), arr(vendor)),
		authorize: method(obj({ vendor, offer: str() }), str()),
		relay: method(obj({ requestId: str(), message: str() }), str()),
	},
});

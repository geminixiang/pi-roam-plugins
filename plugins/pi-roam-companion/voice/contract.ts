import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { arr, method, obj, oneOf, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { companionPlugin } from "../plugin.ts";

const vendor = oneOf("gemini", "openai", "grok", "qwen");
const account = {
	status: method(obj({}), arr(vendor)),
	save: method(obj({ vendor, key: str(), workspace: str() }), arr(vendor)),
	authorize: method(obj({ vendor, offer: str() }), str()),
};
const turn = { requestId: str(), message: str() };

export const Voice = companionPlugin.remote("voice", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { ...account, relay: method(obj(turn), str()) },
});

export const VoiceHub = companionPlugin.remote("voice-hub", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { ...account, relay: method(obj({ session: SessionId, ...turn }), str()) },
});

export const VoiceSessions = companionPlugin.selection("voice-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

import { method, obj, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SAID_MAX } from "@earendil-works/pi-roam/v1/sessions";
import { companionPlugin } from "../plugin.ts";

export const voiceInput = {
	conversation: ConversationKey,
	requestId: str({ min: 1, max: 200 }),
	message: str({ min: 1, max: SAID_MAX }),
};

export const VoiceTurn = companionPlugin.remote("voice-turn", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { ask: method(obj(voiceInput), str()) },
});

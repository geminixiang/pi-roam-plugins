import { method, obj, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { inboxPlugin } from "../plugin.ts";

export const Reader = inboxPlugin.remote("reader", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		ask: method(
			obj({ provider: str(), model: str(), instructions: str(), input: str(), requestId: str() }),
			obj({ answer: str() }),
		),
	},
});

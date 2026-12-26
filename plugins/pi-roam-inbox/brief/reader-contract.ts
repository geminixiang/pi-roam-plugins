import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { evolve, int, opt, method, obj, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { inboxPlugin } from "../plugin.ts";

export const ReaderV1 = inboxPlugin.remote("reader", {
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

export const Reader = evolve(ReaderV1, (edit) =>
	edit.addMethod(
		"turn",
		obj({
			provider: str(),
			model: str(),
			instructions: str(),
			input: str(),
			requestId: str(),
			conversation: opt(ConversationKey),
		}),
		obj({ answer: str(), conversation: ConversationKey, tokens: int() }),
	),
);

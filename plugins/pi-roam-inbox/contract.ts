import {
	admin,
	arr,
	int,
	method,
	nul,
	obj,
	oneOf,
	type Static,
	str,
	union,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./i18n/messages.ts";
import { inboxPlugin } from "./plugin.ts";

const Turn = oneOf("me", "others", "done", "unclear");
const Attention = oneOf("act", "investigate", "track", "quiet");

export const Item = obj({
	seq: int(),
	source: str(),
	type: str(),
	subject: str(),
	title: str(),
	url: str(),
	time: str(),
});
export type Item = Static<typeof Item>;

export const Link = oneOf("connecting", "connected", "offline");
export type Link = Static<typeof Link>;

export const InboxKindV1 = inboxPlugin.thing("inbox", {
	version: 1,
	state: { items: arr(Item), link: Link },
	methods: { addNote: method(obj({ title: str({ min: 1, max: 500 }) })) },
	ticks: {
		read: { label: messages.message("tickRead"), for: "people", gives: ["items", "link"], atLeast: admin },
		add: { label: messages.message("tickAdd"), for: "people", gives: ["read", "addNote"], atLeast: admin },
	},
	seed: { name: "Inbox", input: {} },
});

export const Brief = obj({
	url: str(),
	title: str(),
	repo: str(),
	turn: Turn,
	who: str(),
	todo: str(),
	because: str(),
	at: str(),
});
export type Brief = Static<typeof Brief>;

export const ReaderChoice = obj({ provider: str({ min: 1, max: 200 }), model: str({ min: 1, max: 200 }) });
export type ReaderChoice = Static<typeof ReaderChoice>;

export const InboxKindV2 = InboxKindV1.evolve((edit) =>
	edit
		.addState("briefs", arr(Brief))
		.addState("waiting", int())
		.addState("reader", union([nul(), ReaderChoice]))
		.addMethod("setReader", obj({ reader: union([nul(), ReaderChoice]) }), nul())
		.changeTick("read", { gives: ["items", "link", "briefs", "waiting", "reader"] })
		.changeTick("add", { gives: ["read", "addNote", "setReader"] }),
);

export const Digest = obj({ brief: Brief, attention: Attention });
export type Digest = Static<typeof Digest>;
export const InboxKindV3 = InboxKindV2.evolve((edit) =>
	edit
		.addState("digest", arr(Digest))
		.changeTick("read", { gives: ["items", "link", "briefs", "waiting", "reader", "digest"] }),
);

export const InboxKind = InboxKindV3.evolve((edit) => edit.state("briefs", whileFollowed(arr(Brief))));

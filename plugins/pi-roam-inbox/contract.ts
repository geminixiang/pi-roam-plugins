import { admin, arr, int, method, obj, oneOf, type Static, str } from "@earendil-works/pi-roam/v1";
import { messages } from "./i18n/messages.ts";
import { inboxPlugin } from "./plugin.ts";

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

export const InboxKind = inboxPlugin.thing("inbox", {
	version: 1,
	state: { items: arr(Item), link: Link },
	methods: { addNote: method(obj({ title: str({ min: 1, max: 500 }) })) },
	ticks: {
		read: { label: messages.message("tickRead"), for: "people", gives: ["items", "link"], atLeast: admin },
		add: { label: messages.message("tickAdd"), for: "people", gives: ["read", "addNote"], atLeast: admin },
	},
	seed: { name: "Inbox", input: {} },
});

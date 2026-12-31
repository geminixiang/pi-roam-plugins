import { bool, evolve, method, obj, oneOf, opt, Server, str } from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";

const filters = {
	grant: opt(str({ min: 1 })),
	sender: opt(str({ min: 1 })),
	mentioned: opt(bool()),
	keyword: opt(str({ min: 1 })),
	mode: opt(oneOf("wake", "pending")),
};
export const Subscribe = obj({ room: str({ min: 1 }), ...filters });
export const SubscribeTool = obj({
	workspace: opt(str({ min: 1 })),
	dm: opt(bool()),
	room: opt(str({ min: 1 })),
	...filters,
});
export const ById = obj({ id: str({ min: 1 }) });
export const Ack = obj({ id: str({ min: 1 }), outcome: oneOf("notNeeded", "followUp", "needsHuman") });

export const SubscriptionsV1 = matrix.remote("subscriptions", {
	version: 1,
	params: { conversation: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		sources: method(obj({}), str()),
		subscribe: method(Subscribe, str()),
		subscriptions: method(obj({}), str()),
		unsubscribe: method(ById, str()),
		read: method(ById, str()),
		ack: method(Ack, str()),
	},
});

export const History = obj({ room: str(), thread: opt(str()) });
export const Subscriptions = evolve(SubscriptionsV1, (edit) => edit.addMethod("history", History, str()));

export const channel = (label: string) => label.trim().replace(/^#/, "").toLowerCase();
export function matchesRoom(query: string, id: string, label: string) {
	const room = query.trim();
	return room.startsWith("!") ? room === id : channel(room) === channel(label);
}

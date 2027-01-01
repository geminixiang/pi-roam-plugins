import { createHash } from "node:crypto";
import { arr, bool, int, obj, oneOf, opt, str, type Static } from "@earendil-works/pi-roam/v1";
import type { Message } from "./client.ts";
import type { Grant } from "./grants-server.ts";
export const Filter = {
	sender: opt(str()),
	mentioned: opt(bool()),
	keyword: opt(str()),
	mode: opt(oneOf("wake", "pending")),
};
const destination = { session: str(), conversation: str() };
export const Rule = obj({
	...destination,
	...Filter,
	id: str(),
	grant: str(),
	room: str(),
	account: str(),
	since: int(),
});
export type Rule = Static<typeof Rule>;
const Delivery = obj({
	...destination,
	id: str(),
	grant: str(),
	room: str(),
	event: str(),
	root: str(),
	rules: arr(str()),
	request: str(),
	status: oneOf("pending", "notified", "read", "failed"),
});
export type Delivery = Static<typeof Delivery>;
export const Queue = obj({
	rules: arr(Rule),
	items: arr(Delivery),
	streams: arr(obj({ account: str(), cursor: str(), gaps: arr(str()), encrypted: arr(str()), error: str() })),
	recent: arr(
		obj({ id: str(), rules: arr(str()), root: str(), outcome: oneOf("notNeeded", "followUp", "needsHuman") }),
	),
});
export type Queue = Static<typeof Queue>;
export const empty = (): Queue => ({ rules: [], items: [], streams: [], recent: [] });
export function key(...parts: string[]) {
	return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
export function valid(rule: Rule, grants: Grant[]) {
	return grants.some(
		(g) =>
			g.id === rule.grant &&
			g.room === rule.room &&
			g.account === rule.account &&
			g.session === rule.session &&
			(rule.mode === "pending" || g.allowWake),
	);
}
export function prune(q: Queue, keep: (rule: Rule) => boolean) {
	q.rules = q.rules.filter(keep);
	const ids = new Set(q.rules.map((r) => r.id));
	q.items = q.items.filter((d) => {
		d.rules = d.rules.filter((id) => ids.has(id));
		return d.rules.length > 0;
	});
	q.streams = q.streams.filter((s) => q.rules.some((r) => r.account === s.account));
}
function matches(rule: Rule, e: Message) {
	return (
		e.room === rule.room &&
		!e.encrypted &&
		!e.redacted &&
		!e.redactsId &&
		typeof e.body === "string" &&
		(!rule.sender || rule.sender === e.sender) &&
		(!rule.mentioned || e.mentioned === true) &&
		(!rule.keyword || e.body.toLowerCase().includes(rule.keyword.toLowerCase()))
	);
}
export function route(q: Queue, rules: Rule[], events: Message[]) {
	const added: Delivery[] = [];
	const seen = new Set([...q.recent, ...q.items].map((d) => d.id));
	const current = new Set(q.rules.map((r) => r.id));
	for (const event of events) {
		const perTarget = new Map<string, Delivery>();
		for (const rule of rules) {
			if (!current.has(rule.id) || rule.room !== event.room) continue;
			const { account, room, session, conversation, grant } = rule;
			const original = event.replacesId ?? event.redactsId;
			const prior =
				original && [...q.items, ...q.recent].some((d) => d.root === original && d.rules.includes(rule.id));
			if (!prior && (!matches(rule, event) || (event.time !== undefined && event.time < rule.since))) continue;
			const id = key(account, room, session, conversation, event.id);
			if (seen.has(id)) continue;
			const d =
				perTarget.get(id) ??
				({
					id,
					room,
					session,
					conversation,
					grant,
					event: event.id,
					root: original ?? event.id,
					rules: [],
					request: "",
					status: "pending",
				} satisfies Delivery);
			d.rules.push(rule.id);
			if (rule.mode === "wake") d.request = id;
			perTarget.set(id, d);
		}
		for (const item of perTarget.values()) {
			q.items.push(item);
			added.push(item);
			seen.add(item.id);
		}
	}
	const batches = new Map<string, Delivery[]>();
	for (const d of added) {
		if (!d.request) continue;
		const group = key(d.session, d.conversation);
		const batch = batches.get(group) ?? [];
		batch.push(d);
		batches.set(group, batch);
	}
	return Array.from(batches.values(), (batch) => {
		const request = key(...batch.map((d) => d.id));
		for (const d of batch) d.request = request;
		return request;
	});
}
export function acknowledge(q: Queue, id: string, outcome: Queue["recent"][number]["outcome"]) {
	const d = q.items.find((item) => item.id === id);
	if (!d || d.status !== "read") throw Error("Read this delivery before acknowledging it");
	q.items = q.items.filter((item) => item.id !== id);
	q.recent = [...q.recent.slice(-2047), { id, rules: d.rules, root: d.root, outcome }];
}

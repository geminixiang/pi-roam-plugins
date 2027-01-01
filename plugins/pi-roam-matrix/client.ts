export type Config = {
	origin: string;
	rooms: string[];
	session: string;
	user: string;
	token: string;
};
export type Message = {
	room: string;
	id: string;
	time?: number;
	sender?: string;
	body?: string;
	mentioned?: boolean;
	encrypted?: boolean;
	redacted?: boolean;
	threadRootId?: string;
	replyToId?: string;
	replacesId?: string;
	redactsId?: string;
};

class MissingMessage extends Error {}
class MatrixHttpError extends Error {
	readonly status: number;
	constructor(status: number) {
		super(`Matrix HTTP ${status}`);
		this.status = status;
	}
}

export async function verifiedEdit(
	message: Message,
	get: (room: string, id: string) => Promise<Message>,
): Promise<Message | undefined> {
	const { room, replacesId, sender } = message;
	if (!replacesId) return message;
	if (!sender || message.body === undefined || message.redacted || message.encrypted || replacesId === message.id)
		return;
	let original: Message;
	try {
		original = await get(room, replacesId);
	} catch (error) {
		if (error instanceof MissingMessage || (error instanceof MatrixHttpError && error.status === 404)) return;
		throw error;
	}
	return applyEdit(message, original);
}
function applyEdit(message: Message, original: Message) {
	const { room, replacesId, sender } = message;
	if (!sender || message.body === undefined || message.id === replacesId) return;
	if (
		original.room !== room ||
		original.id !== replacesId ||
		original.sender !== sender ||
		original.replacesId ||
		original.redacted ||
		original.encrypted ||
		original.body === undefined
	)
		return;
	return { ...message, threadRootId: original.threadRootId, replyToId: original.replyToId };
}

const types = ["m.room.message", "m.room.encrypted", "m.room.redaction"];
function eventId(value: unknown) {
	return typeof value === "string" && /^\$\S+$/.test(value) ? value : undefined;
}

function normalize(room: string, e: any, user: string): Message | undefined {
	if (!types.includes(e.type)) return;
	const id = eventId(e.event_id);
	if (!id || (e.room_id !== undefined && e.room_id !== room)) throw Error("Invalid Matrix event");
	const message: Message = { room, id };
	if (typeof e.sender === "string") message.sender = e.sender;
	if (Number.isSafeInteger(e.origin_server_ts)) message.time = e.origin_server_ts;
	if (e.unsigned?.redacted_because) return { ...message, redacted: true };
	if (e.type === "m.room.encrypted") return { ...message, encrypted: true };
	if (e.type === "m.room.redaction") {
		const redactsId = eventId(e.content?.redacts ?? e.redacts);
		return redactsId ? { ...message, redactsId } : undefined;
	}
	const relation = e.content?.["m.relates_to"];
	const edit = relation?.rel_type === "m.replace";
	const content = edit ? e.content["m.new_content"] : e.content;
	if (typeof content?.body !== "string") return;
	if (edit) {
		const target = eventId(relation.event_id);
		if (!target) return;
		message.replacesId = target;
	} else if (relation?.rel_type === "m.thread") message.threadRootId = eventId(relation.event_id);
	const reply = eventId(relation?.["m.in_reply_to"]?.event_id);
	if (!edit && reply && !(message.threadRootId && relation.is_falling_back === true)) message.replyToId = reply;
	const mentions = content["m.mentions"]?.user_ids;
	message.mentioned = Array.isArray(mentions) && mentions.includes(user);
	message.body = reply ? content.body.replace(/^> (?:\* )?<@[^>\n]+>[^\n]*\n(?:> [^\n]*\n)*\n/, "") : content.body;
	return message;
}

export function client(c: Config, session: string, transport = fetch) {
	if (!session || session !== c.session) throw Error("Session not enabled");
	if (
		new URL(c.origin).origin !== c.origin ||
		!c.origin.startsWith("https://") ||
		!c.token ||
		!c.user?.startsWith("@") ||
		!Array.isArray(c.rooms) ||
		!c.rooms.length ||
		!c.rooms.every((x) => /^!(?:[A-Za-z0-9_-]{43}|[^\s/:]+:[^\s/]+)$/.test(x))
	)
		throw Error("Invalid Matrix config");
	async function get(path: string, params: Record<string, string> = {}, version: "v1" | "v3" = "v3") {
		const url = new URL(`/_matrix/client/${version}/${path}`, c.origin);
		url.search = new URLSearchParams(params).toString();
		const res = await transport(url, {
			method: "GET",
			headers: { Authorization: `Bearer ${c.token}` },
			redirect: "error",
			signal: AbortSignal.timeout(25000),
		});
		if (!res.ok) throw new MatrixHttpError(res.status);
		return res.json();
	}
	function events(room: string, items: any[]) {
		const result = new Map<string, Message>();
		for (const item of items) {
			const message = normalize(room, item, c.user);
			if (message && !result.get(message.id)?.redacted) result.set(message.id, message);
		}
		return [...result.values()];
	}
	function roomPath(room: string) {
		if (!c.rooms.includes(room)) throw Error("Room not enabled");
		return `rooms/${encodeURIComponent(room)}`;
	}
	async function byId(room: string, id: string) {
		if (!eventId(id)) throw Error("Invalid Matrix event ID");
		const item = await get(`${roomPath(room)}/event/${encodeURIComponent(id)}`);
		if (item?.event_id !== id) throw Error("Matrix event mismatch");
		return item;
	}
	async function thread(room: string, root: string): Promise<{ messages: Message[]; complete: boolean }> {
		const path = `${roomPath(room)}/relations/${encodeURIComponent(root)}/m.thread`;
		const messages = new Map<string, Message>();
		let complete = true;
		function include(item: any, isRoot: boolean) {
			const original = normalize(room, item, c.user);
			if (!original || original.replacesId || original.redactsId) {
				complete = false;
				return;
			}
			if (
				!isRoot &&
				(original.id === root || (!original.redacted && !original.encrypted && original.threadRootId !== root))
			) {
				complete = false;
				return;
			}
			if (isRoot && original.threadRootId) complete = false;
			const replacement = item.unsigned?.["m.relations"]?.["m.replace"];
			const previous = messages.get(original.id);
			if (previous?.redacted || (previous && !original.redacted && !replacement)) return;
			messages.set(original.id, original);
			if (original.redacted || original.encrypted) {
				complete = false;
				return;
			}
			if (!replacement) return;
			const edit = normalize(room, replacement, c.user);
			if (!edit || !applyEdit(edit, original)) {
				complete = false;
				return;
			}
			messages.set(original.id, { ...original, body: edit.body, mentioned: edit.mentioned });
		}
		const seen = new Set<string>();
		let from: string | undefined;
		const first = await byId(room, root).catch((error: unknown) => {
			if (error instanceof MatrixHttpError && error.status === 404) return;
			throw error;
		});
		if (first) include(first, true);
		else complete = false;
		const pageLimit = 20;
		try {
			for (let page = 1; page <= pageLimit; page++) {
				const result = await get(path, { dir: "b", limit: "100", ...(from ? { from } : {}) }, "v1");
				if (!Array.isArray(result?.chunk) || result.chunk.length > 100) {
					complete = false;
					break;
				}
				for (const item of result.chunk) include(item, false);
				const next = result.next_batch;
				if (next === undefined) break;
				if (typeof next !== "string" || !next || seen.has(next) || page === pageLimit) {
					complete = false;
					break;
				}
				seen.add(next);
				from = next;
			}
		} catch (error) {
			if (!(error instanceof MatrixHttpError && [400, 404].includes(error.status))) throw error;
			complete = false;
		}
		const parent = messages.get(root);
		messages.delete(root);
		const expected = first?.unsigned?.["m.relations"]?.["m.thread"]?.count;
		if (typeof expected === "number" && messages.size < expected) complete = false;
		const ordered = [...messages.values()].toReversed();
		if (parent) ordered.unshift(parent);
		return { complete, messages: ordered };
	}
	async function backfill(room: string, from: string, since: string) {
		const items: any[] = [];
		const seen = new Set<string>();
		while (from !== since) {
			if (typeof from !== "string" || !from || seen.has(from) || seen.size >= 20) return;
			seen.add(from);
			const page = await get(`${roomPath(room)}/messages`, {
				dir: "b",
				from,
				to: since,
				limit: "100",
				filter: JSON.stringify({ types }),
			}).catch((error: unknown) => {
				if (error instanceof MatrixHttpError && [400, 403, 404].includes(error.status)) return;
				throw error;
			});
			if (!Array.isArray(page?.chunk)) return;
			items.push(...page.chunk);
			if (page.end === undefined) break;
			from = page.end;
		}
		return items.toReversed();
	}
	return {
		rooms: () => [...c.rooms],
		async verify() {
			const me = await get("account/whoami");
			if (me.user_id !== c.user) throw Error("Matrix account mismatch");
			const joined = await get("joined_rooms");
			if (!Array.isArray(joined.joined_rooms)) throw Error("Invalid Matrix room response");
			const ids = new Set(joined.joined_rooms);
			return { configured: c.rooms.length, joined: c.rooms.filter((id) => ids.has(id)).length };
		},
		thread,
		async event(this: void, room: string, id: string): Promise<Message> {
			const item = await byId(room, id);
			const message = normalize(room, item, c.user);
			if (!message) throw new MissingMessage("Not a Matrix message");
			return message;
		},
		async read(room: string) {
			const r = await get(`${roomPath(room)}/messages`, {
				dir: "b",
				limit: "30",
			});
			return events(room, r.chunk).toReversed();
		},
		async poll(since?: string) {
			const none = { types: [] };
			const filter = {
				presence: none,
				account_data: none,
				room: {
					rooms: c.rooms,
					state: none,
					ephemeral: none,
					account_data: none,
					timeline: {
						types,
						limit: since ? 50 : 1,
					},
				},
			};
			const r = await get("sync", {
				filter: JSON.stringify(filter),
				set_presence: "offline",
				timeout: since ? "10000" : "0",
				...(since ? { since } : {}),
			});
			if (typeof r.next_batch !== "string" || !r.next_batch) throw Error("Missing Matrix cursor");
			const data = [];
			const gaps = [];
			if (since)
				for (const room of c.rooms) {
					const t = r.rooms?.join?.[room]?.timeline;
					if (!t) continue;
					const earlier = t.limited ? await backfill(room, t.prev_batch, since) : [];
					if (!earlier) gaps.push(room);
					data.push(...events(room, [...(earlier ?? []), ...(t.events ?? [])]));
				}
			return { initial: !since, next: r.next_batch, gaps, events: data };
		},
	};
}

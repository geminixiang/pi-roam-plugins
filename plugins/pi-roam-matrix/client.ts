export type Config = {
	origin: string;
	rooms: string[];
	session: string;
	user: string;
	token: string;
};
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
	async function get(path: string, params: Record<string, string> = {}) {
		const url = new URL("/_matrix/client/v3/" + path, c.origin);
		url.search = new URLSearchParams(params).toString();
		const res = await transport(url, {
			method: "GET",
			headers: { Authorization: `Bearer ${c.token}` },
			redirect: "error",
			signal: AbortSignal.timeout(25000),
		});
		if (!res.ok) throw Error(`Matrix HTTP ${res.status}`);
		return res.json();
	}
	function events(room: string, items: any[]) {
		const out = [];
		const seen = new Set();
		for (const e of items) {
			if (!e.event_id || seen.has(e.event_id) || e.unsigned?.redacted_because) continue;
			seen.add(e.event_id);
			const base = {
				room,
				id: e.event_id,
				time: e.origin_server_ts,
				sender: e.sender,
			};
			if (e.type === "m.room.encrypted") {
				out.push({ ...base, encrypted: true });
				continue;
			}
			if (e.type !== "m.room.message" || typeof e.content?.body !== "string") continue;
			out.push({
				...base,
				body: e.content.body,
				mentioned: e.content["m.mentions"]?.user_ids?.includes(c.user) === true,
				parent: e.content["m.relates_to"]?.event_id,
			});
		}
		return out;
	}
	return {
		rooms: () => c.rooms,
		async verify() {
			const me = await get("account/whoami");
			if (me.user_id !== c.user) throw Error("Matrix account mismatch");
			const joined = await get("joined_rooms");
			if (!Array.isArray(joined.joined_rooms)) throw Error("Invalid Matrix room response");
			const ids = new Set(joined.joined_rooms);
			return { configured: c.rooms.length, joined: c.rooms.filter((id) => ids.has(id)).length };
		},
		async read(room: string) {
			if (!c.rooms.includes(room)) throw Error("Room not enabled");
			const r = await get(`rooms/${encodeURIComponent(room)}/messages`, {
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
						types: ["m.room.message", "m.room.encrypted"],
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
					if (t.limited) gaps.push(room);
					data.push(...events(room, t.events ?? []));
				}
			return { initial: !since, next: r.next_batch, gaps, events: data };
		},
	};
}

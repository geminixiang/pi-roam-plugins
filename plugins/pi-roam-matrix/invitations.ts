import { bridgeFor } from "./bridges.ts";
export type StateEvent = {
	type?: string;
	sender?: string;
	state_key?: string;
	content?: { membership?: string; name?: string; alias?: string; type?: string; displayname?: string };
};
export type SyncRooms = {
	invite?: Record<string, { invite_state?: { events?: StateEvent[] } }>;
	join?: Record<string, { state?: { events?: StateEvent[] } }>;
};
export function roomName(events: StateEvent[], fallback: string) {
	const name = events.find((e) => e.type === "m.room.name")?.content?.name;
	const alias = events.find((e) => e.type === "m.room.canonical_alias")?.content?.alias;
	return [name, alias].find((v) => typeof v === "string" && v.trim()) ?? fallback;
}
export function invitations(rooms: SyncRooms, user: string) {
	return Object.entries(rooms.invite ?? {}).flatMap(([id, room]) => {
		if (!/^!(?:[A-Za-z0-9_-]{43}|[^\s/:]+:matrix\.localhost)$/.test(id) || rooms.join?.[id]) return [];
		const events = room.invite_state?.events ?? [];
		const member = events.find((e) => e.type === "m.room.member" && e.state_key === user);
		if (!bridgeFor(member?.sender) || member?.content?.membership !== "invite") return [];
		const space = events.some((e) => e.type === "m.room.create" && e.content?.type === "m.space");
		return [{ id, name: roomName(events, id), space }];
	});
}
export async function acceptInvitation(
	rooms: SyncRooms,
	user: string,
	choice: { room: string; user: string; name: string },
	join: (path: `rooms/${string}/join`) => Promise<{ room_id?: string }>,
) {
	const found = invitations(rooms, user).find((i) => i.id === choice.room);
	if (!found || choice.user !== user || choice.name !== found.name) return false;
	const result = await join(`rooms/${encodeURIComponent(found.id)}/join`);
	if (result.room_id !== found.id) throw Error("Unexpected room");
	return true;
}

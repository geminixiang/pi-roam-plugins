import type { Trusted } from "./trust-store.ts";
import type { Grant } from "./grants.ts";
import { key, type Rule } from "./routing.ts";
export const trusted = (id: string) => id.startsWith("trusted:");
export const ownerOnlyGrant = (id: string) => trusted(id) || id.startsWith("github:");
export function virtual(room: string) {
	return room.startsWith("workspace:") || room.startsWith("dm:");
}
export function allowlist(t: Trusted, session: string): Grant[] {
	const { account, name } = t;
	const permit = (room: string, label: string, kind: string) => ({
		room,
		label,
		account,
		session,
		allowWake: true,
		id: `trusted:${name}:${kind}:${key(session, account, room)}`,
	});
	return [
		permit("workspace:" + name, name, "all"),
		permit("dm:" + name, name + " (DM)", "dm"),
		...t.rooms.map((r) => permit(r.id, r.label, r.dm ? "direct" : "room")),
	];
}
export function covers(g: Grant, room: string) {
	return (
		trusted(g.id) &&
		!virtual(g.room) &&
		(room.startsWith("workspace:") || (room.startsWith("dm:") && g.id.split(":")[2] === "direct")) &&
		g.id.split(":")[1] === room.split(":")[1]
	);
}
export function expand(rules: Rule[], permits: Grant[]) {
	return rules.flatMap((r) =>
		!virtual(r.room)
			? [r]
			: permits
					.filter((g) => g.account === r.account && g.session === r.session && covers(g, r.room))
					.map((g) => ({ ...r, room: g.room })),
	);
}

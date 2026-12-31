import { connected, portal } from "./slack-bridge.ts";
export { portal } from "./slack-bridge.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { post } from "./account-server.ts";

export type Policy = { generation?: string; team: string; login: string; name: string; user: string };
export type Room = { id: string; label: string; dm: boolean };
export type Portal = {
	id: string;
	membership: string;
	inviter: string;
	sender: string;
	bot: string;
	protocol: string;
	team: string;
	channel: string;
	label: string;
	kind: string;
};

const query = `import sqlite3,json,sys
c=sqlite3.connect('file:/data/homeserver.db?mode=ro',uri=True)
rows=c.execute('''SELECT l.room_id,l.membership,e.sender,j.json FROM local_current_membership l JOIN events e ON e.event_id=l.event_id JOIN current_state_events c ON c.room_id=l.room_id AND c.type='m.bridge' JOIN event_json j ON j.event_id=c.event_id WHERE l.user_id=? AND l.membership IN ('invite','join') ''',(sys.argv[1],))
for room,membership,inviter,raw in rows:
 event=json.loads(raw); b=event.get('content',{}); n=b.get('network') or {}; ch=b.get('channel') or {}
 if n.get('id')!=sys.argv[2]:continue
 print(json.dumps(dict(id=room,membership=membership,inviter=inviter,sender=event.get('sender'),bot=b.get('bridgebot'),protocol=(b.get('protocol') or {}).get('id'),team=n['id'],channel=ch.get('id'),label=ch.get('displayname'),kind=b.get('com.beeper.room_type.v2'))))`;
export async function discover(auth: { user: string; ca: string; token: string }, config: Policy) {
	if (auth.user !== config.user) throw Error("Matrix account changed");
	if (!(await connected(config))) throw Error("Trusted workspace unavailable");
	const { stdout } = await promisify(execFile)(
		"/opt/homebrew/bin/docker",
		["--context", "colima-pi-matrix", "exec", "synapse", "python", "-c", query, config.user, config.team],
		{ timeout: 10000, maxBuffer: 4 * 1024 * 1024 },
	);
	const rooms: Room[] = [];
	for (const line of stdout.trim().split("\n").filter(Boolean)) {
		const row: Portal = JSON.parse(line);
		const room = portal(row, config);
		if (!room) continue;
		if (row.membership === "invite") {
			try {
				const joined = await post(auth.ca, `rooms/${encodeURIComponent(room.id)}/join`, {}, auth.token);
				if (joined.room_id !== room.id) continue;
			} catch {
				console.warn("Matrix: could not join a verified bridged room; will retry");
				continue;
			}
		}
		rooms.push(room);
	}
	return { name: config.name, team: config.team, rooms };
}

import type { IncomingMessage } from "node:http";
import https from "node:https";
import { X509Certificate } from "node:crypto";
import { origin } from "./account-server.ts";
import { localOwner } from "./bridges.ts";

type Auth = { ca: string; user: string; token: string };
const marker = "dev.geminixiang.pi.github";
const title = "GitHub";
const unsafe = () => Error("Cannot verify private GitHub room");
const policy = {
	"m.room.join_rules": { join_rule: "invite" },
	"m.room.history_visibility": { history_visibility: "joined" },
	"m.room.guest_access": { guest_access: "forbidden" },
};

function api({ user, ca, token }: Auth, tag: string, signal: AbortSignal) {
	if (
		user !== localOwner ||
		!token ||
		!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(tag)
	)
		throw unsafe();
	const certificate = new X509Certificate(ca).toString();
	const localpart = `pi-github-${tag}`;
	const alias = `#${localpart}:matrix.localhost`;
	const directory = `directory/room/${encodeURIComponent(alias)}`;
	async function call(path: string, method = "GET", body?: object) {
		signal.throwIfAborted();
		const payload = body && JSON.stringify(body);
		const req = https.request(`${origin}/_matrix/client/v3/${path}`, {
			method,
			agent: false,
			ca: certificate,
			rejectUnauthorized: true,
			signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
			headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
		});
		const response = await new Promise<IncomingMessage>((resolve, reject) => {
			req.on("error", reject);
			req.on("response", resolve);
			req.end(payload);
		});
		const chunks: Buffer[] = [];
		let size = 0;
		for await (const chunk of response) {
			size += chunk.length;
			if (size > 1024 * 1024) throw unsafe();
			chunks.push(chunk);
		}
		let data;
		try {
			data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
		} catch {
			throw unsafe();
		}
		const code = response.statusCode;
		if (code === 404 && path === directory && data?.errcode === "M_NOT_FOUND") return null;
		if (path === "createRoom" && (code === 400 || code === 409) && data?.errcode === "M_ROOM_IN_USE") return null;
		if (code !== 200 || !data) throw Error(`Matrix HTTP ${code}`);
		return data;
	}
	async function lookup() {
		if ((await call("account/whoami")).user_id !== localOwner) throw unsafe();
		const result = await call(directory);
		return result === null ? null : roomId(result.room_id);
	}
	async function verify(room: string) {
		const id = encodeURIComponent(roomId(room));
		if ((await call(`directory/list/room/${id}`)).visibility !== "private") throw unsafe();
		const state = await call(`rooms/${id}/state`);
		if (!Array.isArray(state)) throw unsafe();
		const expected = new Map<string, Record<string, unknown>>([
			...Object.entries(policy),
			["m.room.create", { [marker]: tag, "m.federate": false, room_version: "11" }],
			["m.room.member", { membership: "join" }],
			["m.room.name", { name: title }],
			["m.room.canonical_alias", { alias }],
			["m.room.power_levels", { invite: 100 }],
		]);
		for (const event of state) {
			const fields = expected.get(event?.type);
			if (
				!fields ||
				event.sender !== localOwner ||
				(event.room_id !== undefined && event.room_id !== room) ||
				event.state_key !== (event.type === "m.room.member" ? localOwner : "")
			)
				throw unsafe();
			for (const [key, value] of Object.entries(fields)) if (event.content?.[key] !== value) throw unsafe();
			if (event.type === "m.room.create" && (event.content.type || event.content.predecessor)) throw unsafe();
			expected.delete(event.type);
		}
		if (expected.size) throw unsafe();
		return id;
	}
	return { call, lookup, verify, localpart };
}

function roomId(value: unknown) {
	if (typeof value !== "string" || !/^![a-zA-Z0-9_-]+:matrix\.localhost$/.test(value)) throw unsafe();
	return value;
}

export async function ensureRoom(auth: Auth, tag: string, signal: AbortSignal): Promise<string> {
	const { call, lookup, verify, localpart } = api(auth, tag, signal);
	let room = await lookup();
	if (!room) {
		const created = await call("createRoom", "POST", {
			room_alias_name: localpart,
			room_version: "11",
			name: title,
			visibility: "private",
			preset: "private_chat",
			creation_content: { "m.federate": false, [marker]: tag },
			initial_state: Object.entries(policy).map(([type, content]) => ({ type, state_key: "", content })),
			power_level_content_override: { invite: 100 },
		});
		room = await lookup();
		if (!room || (created && created.room_id !== room)) throw unsafe();
	}
	await verify(room);
	return room;
}

export async function sendNotice(
	auth: Auth,
	tag: string,
	room: string,
	txn: string,
	content: Record<string, unknown>,
	signal: AbortSignal,
): Promise<string> {
	const notice = structuredClone(content);
	if (notice.msgtype !== "m.notice" || typeof notice.body !== "string") throw unsafe();
	if (typeof txn !== "string" || !/^[a-zA-Z0-9_:-][a-zA-Z0-9._:-]{0,254}$/.test(txn)) throw unsafe();
	const { call, lookup, verify } = api(auth, tag, signal);
	if ((await lookup()) !== roomId(room)) throw unsafe();
	const id = await verify(room);
	const result = await call(`rooms/${id}/send/m.room.message/${encodeURIComponent(txn)}`, "PUT", notice);
	if (typeof result.event_id !== "string" || !/^\$[^\s/]+$/.test(result.event_id)) throw unsafe();
	return result.event_id;
}

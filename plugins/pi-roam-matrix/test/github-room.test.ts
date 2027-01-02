import assert from "node:assert/strict";
import { randomUUID, X509Certificate } from "node:crypto";
import { EventEmitter } from "node:events";
import https from "node:https";
import { Readable } from "node:stream";
import test, { type TestContext } from "node:test";
import { rootCertificates } from "node:tls";
import { localOwner } from "../bridges.ts";
import { ensureRoom, sendNotice } from "../github-room.ts";

const tag = randomUUID();
const room = "!fixture:matrix.localhost";
const alias = `#pi-github-${tag}:matrix.localhost`;
const auth = { user: localOwner, ca: rootCertificates[0], token: "fixture" };
const signal = new AbortController().signal;
const notice = { msgtype: "m.notice", body: "Synthetic notification" };
const send = () => sendNotice(auth, tag, room, "github:123", notice, signal);
const state = (type: string, content: Record<string, unknown>, state_key = "") => ({
	type,
	content,
	state_key,
	sender: localOwner,
});

function fixture(t: TestContext) {
	const server = {
		user: localOwner as string,
		room: "",
		visibility: "private",
		conflict: false,
		state: [] as ReturnType<typeof state>[],
		writes: [] as string[],
		response: { event_id: "$event" },
	};
	t.mock.method(https, "request", (url: string, options: https.RequestOptions) => {
		assert.ok(url.startsWith("https://127.0.0.1:18008/_matrix/client/v3/"));
		assert.equal(options.agent, false);
		assert.equal(options.rejectUnauthorized, true);
		assert.equal(options.ca, new X509Certificate(auth.ca).toString());
		assert.ok(options.signal);
		const path = decodeURIComponent(new URL(url).pathname.slice("/_matrix/client/v3/".length));
		const req = new EventEmitter();
		const reply = (body: unknown, statusCode = 200) =>
			req.emit("response", Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { statusCode }));
		return Object.assign(req, {
			end(raw: string) {
				if (options.method === "GET") {
					if (path === "account/whoami") return reply({ user_id: server.user });
					if (path === `directory/room/${alias}`)
						return server.room ? reply({ room_id: server.room }) : reply({ errcode: "M_NOT_FOUND" }, 404);
					if (path === `directory/list/room/${room}`) return reply({ visibility: server.visibility });
					if (path === `rooms/${room}/state`) return reply(server.state);
					assert.fail(path);
				}
				server.writes.push(`${options.method} ${path}`);
				const data = JSON.parse(raw);
				if (path === "createRoom") {
					assert.equal(data.name, "GitHub");
					assert.equal(data.visibility, "private");
					assert.equal(data.preset, "private_chat");
					assert.equal(data.room_alias_name, `pi-github-${tag}`);
					assert.equal(data.creation_content["m.federate"], false);
					assert.equal(data.creation_content["dev.geminixiang.pi.github"], tag);
					server.room = room;
					server.state = [
						state("m.room.create", { ...data.creation_content, room_version: data.room_version }),
						state("m.room.member", { membership: "join" }, localOwner),
						state("m.room.name", { name: data.name }),
						state("m.room.canonical_alias", { alias }),
						state("m.room.power_levels", data.power_level_content_override),
						...data.initial_state.map((event: ReturnType<typeof state>) => ({ ...event, sender: localOwner })),
					];
					return server.conflict ? reply({ errcode: "M_ROOM_IN_USE" }, 409) : reply({ room_id: room });
				}
				assert.deepEqual(data, notice);
				return reply(server.response);
			},
		});
	});
	return server;
}

test("creates once, recovers an alias race and retries with the same transaction", async (t) => {
	const server = fixture(t);
	server.conflict = true;
	assert.equal(await ensureRoom(auth, tag, signal), room);
	assert.equal(await ensureRoom(auth, tag, signal), room);
	const mutable = { ...notice };
	const first = sendNotice(auth, tag, room, "github:123", mutable, signal);
	mutable.msgtype = "m.text";
	assert.equal(await first, "$event");
	assert.equal(await send(), "$event");
	const path = `PUT rooms/${room}/send/m.room.message/github:123`;
	assert.deepEqual(server.writes, ["POST createRoom", path, path]);
	server.response = { event_id: "invalid" };
	await assert.rejects(send());
});

test("rejects a different owner, alias target, unsafe paths and cancellation before writing", async (t) => {
	const server = fixture(t);
	await assert.rejects(ensureRoom({ ...auth, user: "@other:matrix.localhost" }, tag, signal));
	await assert.rejects(ensureRoom(auth, "../", signal));
	await assert.rejects(ensureRoom(auth, tag, AbortSignal.abort()));
	server.user = "@other:matrix.localhost";
	await assert.rejects(ensureRoom(auth, tag, signal));
	assert.deepEqual(server.writes, []);
	server.user = localOwner;
	await ensureRoom(auth, tag, signal);
	await assert.rejects(sendNotice(auth, tag, room, "..", notice, signal));
	await assert.rejects(sendNotice(auth, tag, room, "ok", { msgtype: "m.text", body: "wrong" }, signal));
	await assert.rejects(sendNotice(auth, tag, "!other:matrix.localhost", "id", notice, signal));
	server.room = "!other:matrix.localhost";
	await assert.rejects(send());
	server.room = room;
	server.visibility = "public";
	await assert.rejects(send());
	assert.deepEqual(server.writes, ["POST createRoom"]);
});

test("checks every state snapshot before reuse and before sending", async (t) => {
	const server = fixture(t);
	await ensureRoom(auth, tag, signal);
	const original = server.state;
	for (const extra of [
		state("m.room.encryption", {}),
		state("m.bridge", {}),
		state("m.room.third_party_invite", {}),
		...["invite", "join"].map((membership) => state("m.room.member", { membership }, "@other:matrix.localhost")),
	]) {
		server.state = [...original, extra];
		await assert.rejects(send(), /private GitHub room/);
	}
	for (const event of original) {
		server.state = original.filter((item) => item !== event);
		await assert.rejects(ensureRoom(auth, tag, signal), /private GitHub room/);
		server.state = [...server.state, { ...event, content: {} }];
		await assert.rejects(send(), /private GitHub room/);
	}
	for (const changes of [{ "m.federate": true }, { "dev.geminixiang.pi.github": randomUUID() }, { type: "m.space" }]) {
		server.state = original.map((event) =>
			event.type === "m.room.create" ? { ...event, content: { ...event.content, ...changes } } : event,
		);
		await assert.rejects(send(), /private GitHub room/);
	}
	assert.deepEqual(server.writes, ["POST createRoom"]);
});

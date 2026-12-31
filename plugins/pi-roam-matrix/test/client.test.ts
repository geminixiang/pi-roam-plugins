import test from "node:test";
import assert from "node:assert/strict";
import { client } from "../client.ts";
const config = {
	origin: "https://example.invalid",
	user: "@me:example.invalid",
	rooms: ["!ok:example.invalid"],
	token: "fixture",
	session: "test",
};
const room = config.rooms[0];
const event = {
	type: "m.room.message",
	event_id: "$1",
	content: { body: "hi", "m.mentions": { user_ids: [config.user] } },
};
const fake: typeof fetch = async (input, init) => {
	const url = new URL(input instanceof Request ? input.url : input);
	assert.equal(url.origin, config.origin);
	assert.equal(init?.method, "GET");
	assert.equal(init?.redirect, "error");
	assert.ok(!url.href.includes(config.token));
	const timeline = {
		limited: true,
		events: [event, event, { ...event, event_id: "$2", type: "m.room.encrypted" }],
	};
	return Response.json({
		next_batch: "n",
		chunk: [event],
		rooms: { join: { [room]: { timeline }, forbidden: { timeline } } },
	});
};
test("reject other session and non-HTTPS", () => {
	assert.throws(() => client(config, "no"));
	assert.throws(() => client({ ...config, origin: "http://example.invalid" }, "test"));
});
test("room boundary", async () => {
	const c = client(config, "test", fake);
	await assert.rejects(c.read("other"));
	assert.equal((await c.read(room))[0].id, "$1");
});
test("first poll skips history; scoped, deduplicated, detects gaps, encrypted, mentions", async () => {
	const c = client(config, "test", fake);
	const a = await c.poll();
	assert.deepEqual(a.events, []);
	const b = await c.poll(a.next);
	assert.deepEqual(b.gaps, [room]);
	assert.equal(b.events.length, 2);
	assert.match(JSON.stringify(b.events[0]), /"mentioned":true/);
	assert.doesNotMatch(JSON.stringify(b.events[1]), /"body"/);
});
test("HTTP errors omit response body", async () => {
	await assert.rejects(client(config, "test", async () => new Response("sensitive", { status: 403 })).poll(), {
		message: "Matrix HTTP 403",
	});
});
test("room version 12 uses a serverless room ID", () => {
	const id = "!" + "a".repeat(43);
	assert.deepEqual(client({ ...config, rooms: [id] }, "test", fake).rooms(), [id]);
	assert.throws(() => client({ ...config, rooms: ["!short"] }, "test", fake));
});
test("verify refuses a different account before listing rooms", async () => {
	let calls = 0;
	const c = client(config, "test", async () => {
		calls++;
		return Response.json({ user_id: "@other:example.invalid" });
	});
	await assert.rejects(c.verify(), /account mismatch/);
	assert.equal(calls, 1);
});
test("verify counts configured rooms without disclosing other rooms", async () => {
	const c = client(config, "test", async (url) =>
		Response.json(
			url instanceof URL && url.pathname.endsWith("whoami")
				? { user_id: config.user }
				: { joined_rooms: [room, "!private:example.invalid"] },
		),
	);
	assert.deepEqual(await c.verify(), { configured: 1, joined: 1 });
});

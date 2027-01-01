import test from "node:test";
import assert from "node:assert/strict";
import { client, verifiedEdit } from "../client.ts";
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

const sender = "@author:example.invalid";
const original = {
	...event,
	sender,
	content: {
		...event.content,
		"m.relates_to": { rel_type: "m.thread", event_id: "$root", "m.in_reply_to": { event_id: "$previous" } },
	},
};
const edit = {
	...event,
	event_id: "$edit",
	sender,
	content: {
		...event.content,
		body: "* fallback",
		"m.relates_to": { rel_type: "m.replace", event_id: event.event_id },
		"m.new_content": { body: "hold deployment" },
	},
};
const fail = (status: number) => client(config, config.session, async () => new Response(null, { status }));
function response(value: unknown) {
	return client(config, config.session, async () => Response.json(value));
}

test("event validates room, path and response identity before disclosing content", async () => {
	let calls = 0;
	const c = client(config, config.session, async (url, init) => {
		calls++;
		assert.equal(
			url instanceof URL && url.href,
			`${config.origin}/_matrix/client/v3/rooms/!ok%3Aexample.invalid/event/%241`,
		);
		assert.equal(init?.method, "GET");
		assert.equal(init?.redirect, "error");
		return Response.json({ ...event, unsigned: { redacted_because: {} } });
	});
	await assert.rejects(c.event("!other:example.invalid", event.event_id));
	await assert.rejects(c.event(room, ".."));
	assert.equal(calls, 0);
	assert.deepEqual(await c.event(room, event.event_id), { room, id: event.event_id, redacted: true });
	await assert.rejects(response({ ...event, room_id: "!else:example.invalid" }).event(room, event.event_id));
	await assert.rejects(response(event).event(room, "$other"));
});

test("preserve plain replies and explicit thread replies, not thread compatibility links", async () => {
	const reply = {
		...event,
		content: {
			body: "> <@author:example.invalid> deploy\n> now\n\nack",
			"m.relates_to": { "m.in_reply_to": { event_id: "$edit" } },
		},
	};
	assert.deepEqual(await response(reply).event(room, event.event_id), {
		room,
		id: event.event_id,
		body: "ack",
		replyToId: "$edit",
		mentioned: false,
	});
	const fallback = {
		...original,
		content: { ...original.content, "m.relates_to": { ...original.content["m.relates_to"], is_falling_back: true } },
	};
	const result = await response(fallback).event(room, event.event_id);
	assert.equal(result.threadRootId, "$root");
	assert.equal(result.replyToId, undefined);
});

test("edits recompute mentions and inherit topology only after verifying target", async () => {
	const candidate = await response(edit).event(room, edit.event_id);
	assert.deepEqual(candidate, {
		room,
		id: edit.event_id,
		sender,
		replacesId: event.event_id,
		body: "hold deployment",
		mentioned: false,
	});
	assert.deepEqual(await verifiedEdit(candidate, response(original).event), {
		...candidate,
		threadRootId: "$root",
		replyToId: "$previous",
	});
	for (const invalid of [
		{ ...original, sender: config.user },
		{ ...original, unsigned: { redacted_because: {} } },
		{
			...edit,
			event_id: event.event_id,
			content: { ...edit.content, "m.relates_to": { rel_type: "m.replace", event_id: "$other" } },
		},
	]) {
		assert.equal(await verifiedEdit(candidate, response(invalid).event), undefined);
	}
	assert.equal(await verifiedEdit(candidate, fail(404).event), undefined);
	await assert.rejects(verifiedEdit(candidate, fail(503).event), /503/);
});

test("read distinguishes legacy and current redaction targets without forwarding reasons", async () => {
	const redaction = { type: "m.room.redaction", event_id: "$r", redacts: "$a", content: { reason: "private" } };
	const r = await response({ chunk: [redaction, { ...redaction, event_id: "$s", content: { redacts: "$b" } }] }).read(
		room,
	);
	assert.deepEqual(r, [
		{ room, id: "$s", redactsId: "$b" },
		{ room, id: "$r", redactsId: "$a" },
	]);
});

function limited(pages: Record<string, unknown>) {
	const requests: string[] = [];
	const c = client(config, config.session, async (input) => {
		const url = new URL(input instanceof Request ? input.url : input);
		if (url.pathname.endsWith("/sync")) {
			assert.ok(url.searchParams.get("filter")?.includes("m.room.redaction"));
			const timeline = { limited: true, prev_batch: "p", events: [{ ...event, event_id: "$3" }] };
			return Response.json({ next_batch: "next", rooms: { join: { [room]: { timeline }, other: { timeline } } } });
		}
		assert.ok(url.pathname.endsWith("/rooms/!ok%3Aexample.invalid/messages"));
		assert.equal(url.searchParams.get("to"), "since");
		assert.equal(url.searchParams.get("dir"), "b");
		const from = url.searchParams.get("from")!;
		requests.push(from);
		const page = pages[from];
		return page instanceof Response ? page : Response.json(page);
	});
	return { requests, c };
}

test("limited sync fills only the missing interval, in order, including empty intermediate pages", async () => {
	const { requests, c } = limited({
		p: {
			chunk: [
				{ ...event, event_id: "$3" },
				{ ...event, event_id: "$2" },
			],
			end: "q",
		},
		q: { chunk: [], end: "r" },
		r: { chunk: [event], end: "since" },
	});
	await c.poll();
	assert.deepEqual(requests, []);
	const result = await c.poll("since");
	assert.deepEqual(requests, ["p", "q", "r"]);
	assert.deepEqual(result.gaps, []);
	assert.deepEqual(
		result.events.map((e) => e.id),
		["$1", "$2", "$3"],
	);
});

test("limited sync reports a stuck pagination token instead of claiming coverage", async () => {
	const { requests, c } = limited({ p: { chunk: [], end: "p" } });
	assert.deepEqual((await c.poll("since")).gaps, [room]);
	assert.deepEqual(requests, ["p"]);
});

test("unsupported backfill leaves a visible gap; transient errors retain the old cursor", async () => {
	const denied = limited({ p: new Response(null, { status: 403 }) });
	assert.deepEqual((await denied.c.poll("since")).gaps, [room]);
	const retry = limited({ p: new Response(null, { status: 503 }) });
	await assert.rejects(retry.c.poll("since"), /503/);
});

const root = { ...event, event_id: "$root", sender };
function threadReader(first: unknown, page: (from: string | null) => unknown) {
	return client(config, config.session, async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		assert.equal(init?.method, "GET");
		assert.equal(init?.redirect, "error");
		if (url.pathname === "/_matrix/client/v3/rooms/!ok%3Aexample.invalid/event/%24root")
			return first instanceof Response ? first : Response.json(first);
		assert.equal(url.pathname, "/_matrix/client/v1/rooms/!ok%3Aexample.invalid/relations/%24root/m.thread");
		assert.equal(url.searchParams.get("dir"), "b");
		assert.equal(url.searchParams.get("limit"), "100");
		const result = page(url.searchParams.get("from"));
		return result instanceof Response ? result : Response.json(result);
	});
}

test("thread returns the root then paged replies, deduplicated and edited with original topology", async () => {
	const updated = { ...original, unsigned: { "m.relations": { "m.replace": edit } } };
	const rootEdit = {
		...edit,
		content: {
			...edit.content,
			"m.relates_to": { rel_type: "m.replace", event_id: root.event_id },
			"m.new_content": { body: "new topic" },
		},
	};
	const reader = threadReader({ ...root, unsigned: { "m.relations": { "m.replace": rootEdit } } }, (from) => {
		if (!from) return { chunk: [{ ...original, event_id: "$2" }, updated], next_batch: "next/+" };
		assert.equal(from, "next/+");
		return { chunk: [original] };
	});
	const result = await reader.thread(room, root.event_id);
	assert.equal(result.complete, true);
	assert.deepEqual(
		result.messages.map((m) => [m.id, m.body]),
		[
			["$root", "new topic"],
			["$1", "hold deployment"],
			["$2", "hi"],
		],
	);
	assert.equal(result.messages[1].mentioned, false);
	assert.equal(result.messages[1].replyToId, "$previous");
});

test("thread never reads outside allowed rooms and rejects mixed-room responses", async () => {
	const reader = client(config, config.session, async () => assert.fail("unexpected request"));
	await assert.rejects(reader.thread("!other:example.invalid", root.event_id), /Room not enabled/);
	await assert.rejects(reader.thread(room, ".."), /Invalid Matrix event ID/);
	const mixed = threadReader(root, () => ({ chunk: [{ ...original, room_id: "!other:example.invalid" }] }));
	await assert.rejects(mixed.thread(room, root.event_id), /Invalid Matrix event/);
});

test("redacted copies win, forged replacements and unrelated messages cannot override the thread", async () => {
	const forged = { ...original, unsigned: { "m.relations": { "m.replace": { ...edit, sender: config.user } } } };
	const removed = { ...original, event_id: "$removed", unsigned: { redacted_because: {} } };
	const reader = threadReader(root, () => ({
		chunk: [forged, removed, { ...original, event_id: removed.event_id }, { ...event, event_id: "$other" }],
	}));
	const result = await reader.thread(room, root.event_id);
	assert.equal(result.complete, false);
	assert.deepEqual(
		result.messages.map((m) => [m.id, m.body]),
		[
			["$root", "hi"],
			["$removed", undefined],
			["$1", "hi"],
		],
	);
	assert.equal(result.messages[1].redacted, true);
});

test("thread signals missing history, unavailable relations, token loops and page cap", async () => {
	const missing = threadReader(new Response(null, { status: 404 }), () => ({ chunk: [original] }));
	const partial = await missing.thread(room, root.event_id);
	assert.equal(partial.complete, false);
	assert.equal(partial.messages[0].id, original.event_id);
	const unsupported = threadReader(root, () => new Response(null, { status: 404 }));
	assert.equal((await unsupported.thread(room, root.event_id)).complete, false);
	const gap = threadReader({ ...root, unsigned: { "m.relations": { "m.thread": { count: 2 } } } }, () => ({
		chunk: [original],
	}));
	assert.equal((await gap.thread(room, root.event_id)).complete, false);
	for (const limit of [2, 20]) {
		let calls = 0;
		const reader = threadReader(root, () => {
			calls++;
			return { chunk: [], next_batch: limit === 2 ? "same" : String(calls) };
		});
		assert.equal((await reader.thread(room, root.event_id)).complete, false);
		assert.equal(calls, limit);
	}
});

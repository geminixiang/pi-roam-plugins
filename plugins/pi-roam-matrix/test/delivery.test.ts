import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
	BACKGROUND_CONTEXT as ctx,
	defineFacet,
	untilAborted,
	type SessionId,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { client } from "../client.ts";
import { serveSubscriptions } from "../subscription-server.ts";
import { Subscriptions } from "../subscriptions.ts";

test("private delivery: stable wake on interrupted send, no leaked text, restart, independent consumption and revocation", async (t) => {
	const previous = process.env.PI_CODING_AGENT_DIR;
	const profile = await mkdtemp(join(tmpdir(), "matrix-delivery-"));
	process.env.PI_CODING_AGENT_DIR = profile;
	t.after(async () => {
		if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previous;
		await rm(profile, { recursive: true, force: true });
	});
	const a = uuidv7() as SessionId,
		b = uuidv7() as SessionId;
	const room = "!test:example.org",
		user = "@me:example.org";
	let permits = [a, b].map((session) => ({
		room,
		session,
		label: "Test",
		account: "test",
		id: session,
		allowWake: true,
	}));
	const wakes: string[] = [];
	let active = false;
	const message = {
		event_id: "$test",
		type: "m.room.message",
		sender: "@sender:example.org",
		content: { body: "untrusted urgent", "m.mentions": { user_ids: [user] } },
	};
	const reader = client(
		{ rooms: [room], user, token: "test", session: a, origin: "https://example.org" },
		a,
		async (input) => {
			const url = new URL(input instanceof Request ? input.url : input);
			if (url.pathname.includes("/event/")) return Response.json(message);
			const deliver = active && url.searchParams.has("since");
			return Response.json({
				next_batch: deliver ? "1" : "0",
				rooms: { join: { [room]: { timeline: { events: deliver ? [message, message] : [] } } } },
			});
		},
	);
	const facet = defineFacet((host) =>
		serveSubscriptions(host, {
			access: () => ({
				target: async () => "main",
				wake: async (session, conversation, request, context) => {
					wakes.push(JSON.stringify([session, conversation, request]));
					if (wakes.length === 1) await untilAborted(context);
				},
			}),
			grants: () => ({ list: async () => permits, reader: async () => reader }),
		}),
	);
	let server = await testServer({ facets: [{ name: "geminixiang.matrix", facet }] }, ctx);
	try {
		const worker = async (session: SessionId) => {
			const c = await server.client({ kind: "worker", session }, ctx);
			return {
				subscribe: (mode: "wake" | "pending", keyword?: string) =>
					c.root(
						async (h) =>
							(await h.get(Subscriptions, { conversation: "main" })).subscribe(
								{ room, mode, ...(keyword ? { keyword } : { mentioned: true }) },
								h,
							),
						ctx,
					),
				list: () =>
					c.root(
						async (h) =>
							JSON.parse(await (await h.get(Subscriptions, { conversation: "main" })).subscriptions({}, h)),
						ctx,
					),
				read: (id: string) =>
					c.root(async (h) => (await h.get(Subscriptions, { conversation: "main" })).read({ id }, h), ctx),
				ack: (id: string) =>
					c.root(
						async (h) =>
							(await h.get(Subscriptions, { conversation: "main" })).ack({ id, outcome: "followUp" }, h),
						ctx,
					),
			};
		};
		const A = await worker(a),
			B = await worker(b);
		await A.subscribe("wake");
		await A.subscribe("wake", "urgent");
		await B.subscribe("pending");
		active = true;
		for (let i = 0; i < 100 && !wakes.length; i++) await delay(50);
		const list = await A.list();
		assert.equal(list.deliveries.length, 1);
		assert.equal(wakes.length, 1);
		assert.doesNotMatch(JSON.stringify([list, wakes]), /untrusted/);
		const id = list.deliveries[0].id,
			other = (await B.list()).deliveries[0].id;
		assert.notEqual(id, other);
		await assert.rejects(A.ack(id));
		await assert.rejects(B.read(id));
		await server.stop(ctx);
		permits = permits.filter((g) => g.session === a);
		server = await server.restart(ctx);
		const again = await worker(a);
		await assert.rejects((await worker(b)).read(other));
		for (let i = 0; i < 100 && (await again.list()).deliveries[0].status !== "notified"; i++) await delay(50);
		assert.equal((await again.list()).deliveries[0].status, "notified");
		assert.match(await again.read(id), /untrusted urgent/);
		assert.equal((await again.list()).deliveries[0].status, "read");
		await again.ack(id);
		assert.deepEqual((await again.list()).deliveries, []);
		assert.equal(wakes.length, 2);
		assert.equal(wakes[0], wakes[1]);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(ctx);
	}
});

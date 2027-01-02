import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
	BACKGROUND_CONTEXT as ctx,
	defineFacet,
	uuidv7,
	type ThingId,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { testServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { store } from "../account-server.ts";
import { serveGrants, grants } from "../grants-server.ts";
import { Grants } from "../grants.ts";
import { Confirm } from "../confirmation.ts";
import { serveConfirmation } from "../confirmation-server.ts";
import { serveSubscriptions } from "../subscription-server.ts";
import { Subscriptions } from "../subscriptions.ts";
import { localOwner as user } from "../bridges.ts";

test("explicit GitHub room approval works in an owner-only Shared main without Slack trust, never by room label", async (t) => {
	const profile = await mkdtemp(join(tmpdir(), "github-approval-"));
	const previous = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = profile;
	t.after(async () => {
		if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previous;
		await rm(profile, { recursive: true, force: true });
	});
	const room = "!github:matrix.localhost",
		other = "!other:matrix.localhost",
		session = uuidv7() as SessionId,
		thing = uuidv7() as ThingId;
	let account = "wrong",
		shared = false,
		active = false;
	const binding = async () => ({ room, account });
	const woke = Promise.withResolvers<void>();
	const event = {
		event_id: "$sample",
		type: "m.room.message",
		sender: user,
		content: { msgtype: "m.notice", body: "sample" },
	};
	const services = {
		credentials: async () => ({ user, token: "mock", ca: "mock" }),
		access: () => ({
			target: async (id: string, _ctx: unknown, allow = false) => (id === session && allow && !shared ? "main" : ""),
			wake: async (id: string, conversation: string, _req: string, _ctx: unknown, allow = false) => {
				assert.equal(id, session);
				assert.equal(conversation, "main");
				assert.ok(allow && !shared);
				woke.resolve();
			},
		}),
		localReader: (): typeof fetch => async (input) => {
			assert(input instanceof URL);
			const path = input.pathname;
			if (path.endsWith("whoami")) return Response.json({ user_id: user });
			if (path.endsWith("joined_rooms")) return Response.json({ joined_rooms: [room, other] });
			if (path.includes("/event/")) return Response.json(event);
			const events = active && input.searchParams.has("since") ? [event] : [];
			return Response.json({
				next_batch: events.length ? "after" : "before",
				rooms: { join: { [room]: { timeline: { events } } } },
			});
		},
		syncRooms: async () => ({
			join: Object.fromEntries(
				[room, other].map((id) => [
					id,
					{ state: { events: [{ type: "m.room.name", content: { name: "GitHub" } }] } },
				]),
			),
		}),
		post: async () => {
			throw Error("never join");
		},
	};
	const facet = defineFacet((host) => {
		host.serve(store, () => ({
			load: async () => ({ thing, token: "handle" }),
			save: async () => null,
			drop: async () => null,
		}));
		serveGrants(host, services, binding);
		serveSubscriptions(host, { access: services.access, grants: (self) => grants(self, services) }, binding);
		serveConfirmation(host, services, binding);
	});
	const server = await testServer({ facets: [{ name: "geminixiang.matrix", facet }] }, ctx);
	try {
		const page = await server.client(await owner(server, ctx), ctx);
		const worker = await server.client({ kind: "worker", session }, ctx);
		await worker.root(async (h) => {
			const api = await h.get(Subscriptions, { conversation: "main" });
			assert.equal(await api.sources({}, h), "[]");
			await assert.rejects(api.subscribe({ room, mode: "wake" }, h));
		}, ctx);
		await page.root(async (h) => {
			const api = await h.get(Confirm, {});
			const card = {
				session,
				conversation: "main",
				user,
				label: "GitHub",
				invited: false,
				filters: { room, mode: "wake" as const },
			};
			assert.equal((await api.follow(card, h)).ok, false);
			account = (await (await h.get(Grants, {})).inspect({ user }, h)).account;
			for (const patch of [{ filters: { room: other } }, { invited: true }, { conversation: "changed" }])
				assert.equal((await api.follow({ ...card, ...patch }, h)).ok, false);
			shared = true;
			assert.equal((await api.follow(card, h)).ok, false);
			shared = false;
			assert.equal((await api.follow(card, h)).ok, true);
		}, ctx);
		active = true;
		await woke.promise;
		await worker.root(async (h) => {
			const api = await h.get(Subscriptions, { conversation: "main" });
			const sources = JSON.parse(await api.sources({}, h));
			assert.equal(sources.length, 1);
			assert.match(sources[0].grant, /^github:/);
			const { deliveries } = JSON.parse(await api.subscriptions({}, h));
			const { id } = deliveries[0];
			shared = true;
			await assert.rejects(api.read({ id }, h));
			await assert.rejects(api.sources({}, h));
			shared = false;
			assert.match(await api.read({ id }, h), /sample/);
			await api.ack({ id, outcome: "notNeeded" }, h);
			await assert.rejects(api.history({ room }, h));
		}, ctx);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(ctx);
	}
});

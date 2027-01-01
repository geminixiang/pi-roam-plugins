import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { BACKGROUND_CONTEXT as ctx, defineFacet, uuidv7, type ThingId } from "@earendil-works/pi-roam/v1";
import { testServer, owner, person } from "@earendil-works/pi-roam/v1/testing";
import { store } from "../account-server.ts";
import { serveGrants, grants } from "../grants-server.ts";
import { Confirm } from "../confirmation.ts";
import { serveConfirmation } from "../confirmation-server.ts";
import { serveSubscriptions, Store } from "../subscription-server.ts";
import type { SyncRooms } from "../invitations.ts";

test("one owner action joins only the selected invitation, grants and subscribes once; no silent upgrade", async (t) => {
	const previous = process.env.PI_CODING_AGENT_DIR;
	const profile = await mkdtemp(join(tmpdir(), "follow-"));
	process.env.PI_CODING_AGENT_DIR = profile;
	t.after(async () => {
		if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previous;
		await rm(profile, { recursive: true, force: true });
	});
	const user = "@owner:matrix.localhost",
		room = "!dev:matrix.localhost",
		session = uuidv7(),
		conversation = "original",
		label = "#devops";
	let joins = 0;
	const thing = uuidv7() as ThingId;
	const entry = { type: "m.room.name", content: { name: label } };
	const services = {
		credentials: async () => ({ user, token: "fake", ca: "fixture" }),
		access: () => ({
			target: async (id: string) => (id === session ? conversation : ""),
			wake: async () => {
				throw Error("unexpected wake");
			},
		}),
		localReader: (): typeof fetch => async (input) => {
			assert(input instanceof URL);
			if (input.pathname.endsWith("whoami")) return Response.json({ user_id: user });
			if (input.pathname.endsWith("joined_rooms")) return Response.json({ joined_rooms: joins ? [room] : [] });
			assert(input.pathname.endsWith("sync"));
			return Response.json({ next_batch: "now" });
		},
		syncRooms: async (): Promise<SyncRooms> =>
			joins
				? { join: { [room]: { state: { events: [entry] } } } }
				: {
						invite: {
							[room]: {
								invite_state: {
									events: [
										entry,
										{
											type: "m.room.member",
											sender: "@slackbot:matrix.localhost",
											state_key: user,
											content: { membership: "invite" },
										},
									],
								},
							},
						},
					},
		post: async (_ca: string, path: string) => {
			assert.equal(path, "rooms/!dev%3Amatrix.localhost/join");
			joins++;
			return { room_id: room };
		},
	};
	const facet = defineFacet((host) => {
		host.serve(store, () => ({
			load: async () => ({ thing, token: "fixture" }),
			save: async () => null,
			drop: async () => null,
		}));
		serveGrants(host, services);
		serveSubscriptions(host, { access: services.access, grants: (self) => grants(self, services) });
		serveConfirmation(host, services);
	});
	const server = await testServer({ facets: [{ name: "geminixiang.matrix", facet }] }, ctx);
	try {
		const args = {
			session,
			conversation,
			user,
			label,
			invited: true,
			filters: { room, keyword: "incident", mode: "pending" as const },
		};
		const guest = await server.client(await person(server, { name: "Guest" }, ctx), ctx);
		await assert.rejects(guest.root(async (h) => (await h.get(Confirm, {})).follow(args, h), ctx));
		const client = await server.client(await owner(server, ctx), ctx);
		await client.root(async (h) => {
			const api = await h.get(Confirm, {});
			for (const patch of [
				{ session: "other" },
				{ conversation: "moved" },
				{ user: "wrong" },
				{ label: "changed" },
				{ invited: false },
			])
				assert.equal((await api.follow({ ...args, ...patch }, h)).ok, false);
			assert.equal(joins, 0);
			for (let i = 0; i < 2; i++) assert.equal((await api.follow(args, h)).ok, true);
			assert.equal(joins, 1);
			assert.equal((await api.follow({ ...args, filters: { room, mode: "wake" } }, h)).ok, false);
		}, ctx);
		const q = await server.host.root(async (h) => (await h.get(Store, {})).snapshot({}, h), ctx);
		assert.equal(q.rules.length, 1);
		assert.partialDeepStrictEqual(q.rules[0], { session, room, conversation, keyword: "incident", mode: "pending" });
		assert.equal(q.streams[0].cursor, "now");
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(ctx);
	}
});

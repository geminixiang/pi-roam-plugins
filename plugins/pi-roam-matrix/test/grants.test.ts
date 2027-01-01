import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
	BACKGROUND_CONTEXT as ctx,
	contribute,
	defineFacet,
	type SessionId,
	type ThingId,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { owner, person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { store } from "../account-server.ts";
import { grants, serveGrants } from "../grants-server.ts";
import { Grants } from "../grants.ts";

test("only the owner can grant joined rooms; changes, revocation and a fresh login invalidate old readers", async (t) => {
	const profile = await mkdtemp(join(tmpdir(), "matrix-grants-"));
	const before = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = profile;
	t.after(async () => {
		if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = before;
		await rm(profile, { recursive: true, force: true });
	});
	const user = "@mock:example.org";
	const room = "!joined:example.org";
	const session = uuidv7() as SessionId;
	const thing = uuidv7() as ThingId;
	let token = "first-handle";
	let me = user;
	let joined = [room];
	const services = {
		credentials: async () => ({ user, token: "test-credential", ca: "test-ca" }),
		localReader: (): typeof fetch => async (input) =>
			Response.json(
				input instanceof URL && input.pathname.endsWith("whoami") ? { user_id: me } : { joined_rooms: joined },
			),
		access: () => ({ target: async (id: string) => (id === session ? "private-main" : ""), wake: async () => {} }),
	};
	let background!: ReturnType<typeof grants>;
	const facet = defineFacet((host) => {
		host.serve(store, () => ({
			load: async () => (token ? { thing, token } : null),
			save: async () => null,
			drop: async () => null,
		}));
		serveGrants(host, services);
		contribute(host, "geminixiang.matrix.test-grants", (self) => {
			background = grants(self, services);
		});
	});
	const server = await testServer({ facets: [{ name: "geminixiang.matrix", facet }] }, ctx);
	try {
		const client = await server.client(await owner(server, ctx), ctx);
		const guest = await server.client(await person(server, { name: "Guest" }, ctx), ctx);
		await assert.rejects(guest.root(async (h) => (await h.get(Grants, {})).inspect({ user }, h), ctx));
		await client.root(async (h) => {
			const api = await h.get(Grants, {});
			const { account } = await api.inspect({ user }, h);
			assert.ok(account && account !== token);
			const request = { account, room, label: "Fixture", session, allowWake: false, id: "" };
			assert.deepEqual((await api.allow({ ...request, session: uuidv7() }, h)).grants, []);
			assert.deepEqual((await api.allow({ ...request, room: "!other:example.org" }, h)).grants, []);
			me = "@other:example.org";
			assert.deepEqual((await api.allow(request, h)).grants, []);
			me = user;
			const [first] = (await api.allow(request, h)).grants;
			assert.ok(first?.id);
			assert.deepEqual(await background.list(ctx), [first]);
			assert.deepEqual((await background.reader(first, [room], ctx)).rooms(), [room]);
			await assert.rejects(background.reader(first, [room, "!other:example.org"], ctx));
			joined = [];
			await assert.rejects(background.reader(first, [room], ctx));
			joined = [room];
			const [second] = (await api.allow({ ...first, allowWake: true }, h)).grants;
			assert.ok(second?.id && second.id !== first.id);
			await assert.rejects(background.reader(first, [room], ctx));
			assert.deepEqual((await api.revoke({ account, id: first.id }, h)).grants, [second]);
			assert.deepEqual((await api.revoke({ account, id: second.id }, h)).grants, []);
			const [third] = (await api.allow(request, h)).grants;
			assert.ok(third?.id && third.id !== first.id);
			token = "";
			assert.deepEqual(await background.list(ctx), []);
			token = "second-handle";
			assert.notEqual((await api.inspect({ user }, h)).account, account);
			assert.deepEqual((await api.allow(request, h)).grants, []);
			await assert.rejects(background.reader(third, [room], ctx));
		}, ctx);
	} finally {
		await server.close(ctx);
	}
});

import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BACKGROUND_CONTEXT as ctx, defineFacet, type ThingId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { owner, person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { store } from "../account-server.ts";
import { policy, trustKey } from "../trust-store.ts";
import { WorkspaceAccess } from "../workspace-access.ts";
import { serveWorkspaceAccess } from "../workspace-access-server.ts";

const user = "@owner:matrix.localhost";
const first = { id: "TTEST-UTEST", name: "Acme - private@example.invalid", state: { state_event: "CONNECTED" } };
const other = { ...first, id: "TOTHER-W123", name: "demo-two - demo@example.invalid" };
const config = { user, team: "TTEST", login: first.id, name: "acme" };

test("only the verified owner can select one connected Slack login and revoke that exact policy", async (t) => {
	const profile = await mkdtemp(join(tmpdir(), "matrix-access-"));
	const before = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = profile;
	t.after(async () => {
		if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = before;
		await rm(profile, { recursive: true, force: true });
	});
	let handle = "test-handle",
		identity = user,
		me = user;
	let connected = true,
		changeAccount = false,
		offline = false;
	let calls = 0;
	const thing = uuidv7() as ThingId;
	const facet = defineFacet((host) => {
		host.serve(store, () => ({
			load: async () => (handle ? { thing, token: handle } : null),
			save: async () => null,
			drop: async () => null,
		}));
		serveWorkspaceAccess(host, {
			credentials: async () => ({ user: identity, token: "test-token", ca: "fixture" }),
			localReader: (): typeof fetch => async (input, init) => {
				assert.ok(input instanceof URL);
				assert.equal(input.pathname, "/_matrix/client/v3/account/whoami");
				assert.equal(init?.method, "GET");
				assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-token");
				return Response.json({ user_id: me });
			},
			provision: async (route) => {
				calls++;
				assert.equal(route, "whoami");
				if (offline) throw Error("private@example.invalid test-token");
				if (changeAccount) handle = "new-handle";
				return {
					logins: [
						connected ? first : { ...first, state: { state_event: "DISCONNECTED" } },
						other,
						{ ...first, id: "bad-id" },
						{ ...first, id: "TBAD-U1", name: "private@example.invalid" },
						{ ...first, id: "TBAD-U2", name: "malformed name - user@example.invalid" },
						{ ...first, id: "TDUP-U1" },
						{ ...first, id: "TDUP-U1" },
					],
				};
			},
		});
	});
	const server = await testServer({ facets: [{ name: "geminixiang.matrix", facet }] }, ctx);
	try {
		const path = join(server.dataDir, "matrix-trust.json");
		const guest = await server.client(await person(server, { name: "Guest" }, ctx), ctx);
		const enable = { login: first.id, enable: true };
		await assert.rejects(guest.root(async (h) => (await h.get(WorkspaceAccess, {})).change(enable, h), ctx));
		const client = await server.client(await owner(server, ctx), ctx);
		await client.root(async (h) => {
			const api = await h.get(WorkspaceAccess, {});
			identity = "@other:matrix.localhost";
			assert.deepEqual((await api.inspect({}, h)).accounts, []);
			identity = user;
			me = "@someone:matrix.localhost";
			assert.equal((await api.change(enable, h)).selected, "");
			assert.equal(calls, 0);
			me = user;
			const initial = await api.inspect({}, h);
			assert.deepEqual(initial, {
				selected: "",
				accounts: [
					{ login: first.id, name: "acme" },
					{ login: other.id, name: "demo-two" },
				],
				status: "",
			});
			connected = false;
			assert.equal((await api.change(enable, h)).selected, "");
			connected = true;
			changeAccount = true;
			assert.equal((await api.change(enable, h)).selected, "");
			changeAccount = false;
			assert.equal(await policy(path), null);
			const result = await api.change(enable, h);
			assert.equal(result.selected, first.id, result.status);
			assert.equal((await stat(path)).mode & 0o777, 0o600);
			const created = await policy(path);
			assert.ok(created?.generation);
			assert.partialDeepStrictEqual(created, config);
			assert.notEqual(trustKey("login", created), trustKey("login", config));
			const original = await readFile(path, "utf8");
			assert.doesNotMatch(original, /test-token|example.invalid|handle/);
			for (const action of [true, false]) {
				assert.equal((await api.change({ login: other.id, enable: action }, h)).selected, first.id);
				assert.equal(await readFile(path, "utf8"), original);
			}
			offline = true;
			const view = await api.inspect({}, h);
			assert.equal(view.selected, first.id);
			assert.deepEqual(view.accounts, []);
			assert.doesNotMatch(JSON.stringify(view), /test-token|example.invalid/);
			assert.equal((await api.change({ login: first.id, enable: false }, h)).selected, "");
			assert.equal(await policy(path), null);
			offline = false;
			await api.change(enable, h);
			const recreated = await policy(path);
			assert.ok(recreated);
			assert.notEqual(trustKey("login", recreated), trustKey("login", created));
			await api.change({ login: first.id, enable: false }, h);
			await writeFile(path, original, { mode: 0o600 });
			await chmod(path, 0o644);
			await api.change({ login: first.id, enable: false }, h);
			assert.equal(await readFile(path, "utf8"), original);
			await unlink(path);
			const target = join(profile, "unrelated");
			await symlink(target, path);
			await api.change(enable, h);
			await assert.rejects(stat(target), { code: "ENOENT" });
			await unlink(path);
			await Promise.all([api.change(enable, h), api.change({ login: other.id, enable: true }, h)]);
			assert.ok([first.id, other.id].includes((await policy(path))!.login));
		}, ctx);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(ctx);
	}
});

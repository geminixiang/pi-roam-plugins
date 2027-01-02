import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { loadRegistry } from "../../acp/registry-cache.ts";

const registry = {
	version: "1.0.0",
	agents: [
		{
			id: "test-agent",
			name: "Test",
			version: "1.0.0",
			website: "https://example.org",
			distribution: { npx: { package: "test-agent@1.0.0" } },
		},
	],
};
async function fixture(t: TestContext) {
	const root = await mkdtemp(join(tmpdir(), "acp-registry-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const dir = join(root, "geminixiang.acp");
	return { root, dir, file: join(dir, "registry.json") };
}

test("loads the stable registry on demand, coalesces per root and reuses its private disk copy for an hour", async (t) => {
	const { root, dir, file } = await fixture(t);
	const other = await fixture(t);
	const request = t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
		assert.equal(url, "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json");
		assert.equal(init.redirect, "error");
		assert.ok(init.signal);
		return Response.json(registry);
	});
	const [one, two] = await Promise.all([loadRegistry(root), loadRegistry(`${root}/.`)]);
	assert.deepEqual(one, two);
	assert.equal(one.stale, false);
	assert.equal(one.agents.length, 1);
	assert.equal(request.mock.callCount(), 1);
	assert.equal((await stat(file)).mode & 0o777, 0o600);
	assert.equal((await stat(dir)).mode & 0o777, 0o700);
	assert.deepEqual(JSON.parse(await readFile(file, "utf8")), registry);
	const recent = new Date(Date.now() - 59 * 60_000);
	await utimes(file, recent, recent);
	assert.deepEqual(await loadRegistry(root), one);
	assert.equal(request.mock.callCount(), 1);
	await loadRegistry(other.root);
	assert.equal(request.mock.callCount(), 2);
});

test("refresh failures retain stale validated data without extending its TTL", async (t) => {
	const { root, dir, file } = await fixture(t);
	const next = { ...registry, agents: [{ ...registry.agents[0], name: "Updated" }] };
	const replies = [
		Response.json(registry),
		new Response(null, { status: 503 }),
		Response.json({}),
		new Response("{bad"),
		Response.json(next),
	];
	t.mock.method(globalThis, "fetch", () => replies.shift());
	const { agents } = await loadRegistry(root);
	await utimes(file, 0, 0);
	for (let i = 0; i < 3; i++) {
		assert.deepEqual(await loadRegistry(root), { agents, stale: true });
		assert.equal((await stat(file)).mtimeMs, 0);
		assert.deepEqual(JSON.parse(await readFile(file, "utf8")), registry);
	}
	assert.equal((await loadRegistry(root)).stale, false);
	assert.deepEqual(JSON.parse(await readFile(file, "utf8")), next);
	assert.deepEqual(await readdir(dir), ["registry.json"]);
});

test("rejects redirects, oversized responses and invalid caches, then allows retry", async (t) => {
	const { root, dir, file } = await fixture(t);
	const replies = [
		Response.redirect("https://example.org"),
		Response.json(registry, { headers: { "content-length": "2000000" } }),
		new Response(JSON.stringify(registry) + " ".repeat(2_000_000)),
		Response.json(registry),
		new Response(null, { status: 500 }),
	];
	t.mock.method(globalThis, "fetch", () => replies.shift());
	for (let i = 0; i < 3; i++) {
		await assert.rejects(loadRegistry(root), /official ACP registry/);
		assert.deepEqual(await readdir(dir), []);
	}
	assert.equal((await loadRegistry(root)).stale, false);
	await writeFile(file, "not JSON");
	await assert.rejects(loadRegistry(root), /official ACP registry/);
});

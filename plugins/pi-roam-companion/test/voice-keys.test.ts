import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type Reference, type ThingId } from "@earendil-works/pi-roam/v1";
import type { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { keyStore } from "../voice/keys.ts";

function fixture() {
	const thing = "fixture" as ThingId;
	const index = new Map<string, string>();
	const vault = new Map<string, Uint8Array>();
	const copies: Uint8Array[] = [];
	let next = 0;
	const secrets: Partial<Reference<typeof Secrets>> = {
		async put({ thing: owner, value }) {
			assert.equal(owner, thing);
			const token = String(++next);
			vault.set(token, value.slice());
			copies.push(value);
			return token;
		},
		async replace({ token, value }) {
			assert.ok(vault.has(token));
			copies.push(value);
			vault.set(token, value.slice());
			return null;
		},
		async get({ token }) {
			const bytes = vault.get(token)!.slice();
			copies.push(bytes);
			return bytes;
		},
		async remove({ token }) {
			vault.delete(token);
			return null;
		},
		async keepOnly({ tokens }) {
			for (const token of vault.keys()) if (!tokens?.includes(token)) vault.delete(token);
			return null;
		},
	};
	const store = keyStore(
		secrets as Reference<typeof Secrets>,
		{
			list: async () => new Map(index),
			async set(vendor, token) {
				if (token) index.set(vendor, token);
				else index.delete(vendor);
			},
		},
		async () => thing,
	);
	return { store, index, vault, copies };
}

it("lists configured vendors without opening secrets and keeps Qwen workspace out of the index", async () => {
	const { store, index, copies } = fixture();
	assert.deepEqual(await store.status(ctx), []);
	for (const name of ["gemini", "openai", "grok", "qwen"] as const)
		await store.save(name, `mock-${name}`, "room", ctx);
	assert.deepEqual(await store.status(ctx), ["gemini", "openai", "grok", "qwen"]);
	assert.deepEqual([...index.values()], ["1", "2", "3", "4"]);
	assert.equal(copies.length, 4);
	assert.deepEqual(await store.read("qwen", ctx), { key: "mock-qwen", workspace: "room" });
	assert.deepEqual(await store.read("grok", ctx), { key: "mock-grok", workspace: "" });
	assert.ok(copies.every((bytes) => bytes.every((byte) => byte === 0)));
});

it("orders simultaneous writes, recovers orphaned values and clears only the selected vendor", async () => {
	const { store, vault } = fixture();
	await Promise.all([store.save("grok", "first", "", ctx), store.save("grok", "second", "", ctx)]);
	assert.equal(vault.size, 1);
	assert.equal((await store.read("grok", ctx)).key, "second");
	await store.save("gemini", "other", "", ctx);
	vault.set("orphan", new Uint8Array());
	await store.recover(ctx);
	assert.equal(vault.size, 2);
	await store.save("grok", "", "", ctx);
	await store.save("grok", "", "", ctx);
	assert.equal(vault.size, 1);
	assert.deepEqual(await store.status(ctx), ["gemini"]);
	await assert.rejects(store.read("grok", ctx), /not configured/);
});

it("does not expose malformed secret bytes in errors and clears the read buffer", async () => {
	const { store, vault, copies } = fixture();
	await store.save("qwen", "mock", "room", ctx);
	vault.set("1", new TextEncoder().encode("sensitive"));
	await assert.rejects(store.read("qwen", ctx), { message: "Invalid voice credential" });
	assert.ok(copies.at(-1)?.every((byte) => byte === 0));
});

import test from "node:test";
import assert from "node:assert/strict";
import { rootCertificates } from "node:tls";
import { localReader, readerPath } from "../local.ts";
test("private trust cannot target a remote endpoint or a non-Matrix route", async () => {
	const origin = "https://127.0.0.1:18008";
	const ca = rootCertificates[0];
	assert.throws(() => localReader("https://example.org", ca));
	assert.throws(() => localReader(origin, "invalid certificate"));
	const read = localReader(origin, ca);
	const args = { method: "GET", redirect: "error" } as const;
	for (const u of [
		"https://example.org/_matrix/client/v3/sync",
		origin + "/admin",
		origin + "/_matrix/client/v3/../../../admin",
	])
		await assert.rejects(read(new URL(u), args), /GET only/);
	await assert.rejects(read(new URL(origin + "/_matrix/client/v3/sync"), { ...args, method: "POST" }), /GET only/);
});

test("local TLS permits Matrix thread lookups, not arbitrary v1 APIs", () => {
	assert.ok(readerPath("/_matrix/client/v1/rooms/!test%3Amatrix.localhost/relations/%24root/m.thread"));
	assert.ok(!readerPath("/_matrix/client/v1/admin"));
	assert.ok(!readerPath("/_matrix/client/v1/rooms/!test/relations/%24root/m.replace"));
});

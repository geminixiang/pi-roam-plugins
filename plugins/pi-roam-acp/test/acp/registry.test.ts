import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtemp, writeFile, rm, rename, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registry } from "../../acp/registry-data.ts";
import { directory, prepare } from "../../acp/registry.ts";
import type { Entry } from "../../provider/directory.ts";

const selection = ({ label, id, version, state, source }: Entry) => ({
	label,
	command: `registry:${id}`,
	args: [version, state, source],
});
it("has 42 distinct additional profiles, excluding the three shortcuts and OpenCode alias", () => {
	assert.equal(registry.length, 42);
	assert.equal(new Set(registry.map((x) => x.id)).size, 42);
	for (const r of registry) {
		assert.match(r.url, /^https:\/\//);
		assert.match(r.command, /^[a-z0-9.-]+$/);
		assert(!["opencode-v2", "claude-acp", "codex-acp", "antigravity-acp"].includes(r.id));
	}
});
it("discovers installed agents without executing them and binds the selected source and launch arguments", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "acp directory "));
	t.after(() => rm(root, { recursive: true, force: true }));
	const binaries = ["opencode", "cursor-agent", "copilot", "gemini", "npm", "muse"];
	for (const bin of binaries) await writeFile(join(root, bin), `#!/bin/sh\ntouch "${root}/ran"\n`, { mode: 0o700 });
	const entries = await directory(root);
	const row = (id: string) => {
		const r = entries.find((x) => x.id === id);
		assert(r);
		return r;
	};
	assert.equal(row("qwen-code").state, "install");
	assert.equal(row("devin").state, "manual");
	for (const [id, bin, flag] of [
		["opencode", "opencode", "acp"],
		["cursor", "cursor-agent", "acp"],
		["github-copilot-cli", "copilot", "--acp"],
		["gemini", "gemini", "--acp"],
	]) {
		const r = row(id);
		assert.equal(r.state, "installed");
		assert.deepEqual(await prepare(selection(r), root, root), {
			label: r.label,
			command: join(root, bin),
			args: [flag],
		});
	}
	assert.deepEqual((await prepare(selection(row("muse-code")), root, root)).args, [
		"MUSE_EXPERIMENTAL_ACP=on",
		join(root, "muse"),
		"acp",
	]);
	const input = selection(row("gemini"));
	await assert.rejects(prepare({ ...input, args: [...input.args, "--other"] }, root, root), /changed/);
	await assert.rejects(prepare(selection(row("devin")), root, root), /changed/);
	assert.deepEqual((await readdir(root)).toSorted(), binaries.toSorted());
	await rename(join(root, "gemini"), join(root, "gone"));
	await assert.rejects(prepare(input, root, root), /changed/);
	await assert.rejects(prepare({ ...input, command: "registry:made-up" }, root, root), /Unknown/);
});

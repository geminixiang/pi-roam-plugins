import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { mkdtemp, writeFile, rm, rename, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installedAgents, offers, prepare, selectedPlan } from "../../acp/registry.ts";
import { parseRegistry, platform } from "../../acp/registry-index.ts";
import { combine, selection, nextLabel } from "../../provider/directory.ts";

const agent = {
	id: "new-agent",
	name: "New Agent",
	version: "1.2.3",
	website: "https://example.org",
	distribution: { npx: { package: "@test/agent@1.2.3", args: ["acp"] } },
};
const index = (...agents: unknown[]) => parseRegistry({ version: "1.0.0", agents });
async function fixture(t: TestContext, binaries: string[]) {
	const root = await mkdtemp(join(tmpdir(), "acp directory "));
	t.after(() => rm(root, { recursive: true, force: true }));
	for (const bin of binaries) await writeFile(join(root, bin), `#!/bin/sh\ntouch "${root}/ran"\n`, { mode: 0o700 });
	return root;
}
it("reads only stable v1 records and rejects ambiguous identities and unsafe metadata", () => {
	assert.throws(() => parseRegistry({ version: "2.0.0", agents: [agent] }));
	assert.throws(() => index(agent, agent));
	for (const patch of [{ website: "javascript:void(0)" }, { name: "Hidden\u202e" }, { id: "../bad" }])
		assert.throws(() => index({ ...agent, ...patch }));
	assert.deepEqual(index({ ...agent, preview: { version: "2.0.0" } }), index(agent));
});
it("detects reviewed local commands offline without running them or accepting remote arguments", async (t) => {
	const bins = ["opencode", "cursor-agent", "copilot", "gemini", "npm", "muse"];
	const root = await fixture(t, bins);
	const previous = process.env.PATH;
	process.env.PATH = root;
	t.after(() => {
		process.env.PATH = previous;
	});
	const fetch = t.mock.method(globalThis, "fetch", () => {
		throw Error("unexpected network");
	});
	const rows = await installedAgents(root);
	assert.equal(rows.length, 5);
	for (const [id, bin, flag] of [
		["opencode", "opencode", "acp"],
		["cursor", "cursor-agent", "acp"],
		["github-copilot-cli", "copilot", "--acp"],
		["gemini", "gemini", "--acp"],
	]) {
		const item = rows.find((r) => r.id === id);
		assert(item);
		assert.equal(item.state, "installed");
		assert.deepEqual(await prepare(selection(item), root), {
			label: item.label,
			command: join(root, bin),
			args: [flag],
		});
	}
	const remote = index({
		...agent,
		id: "opencode",
		distribution: { npx: { package: "bad@1.2.3", args: ["untrusted"] } },
	});
	const entries = (await offers(remote, root)).map((r) => r.entry);
	assert.deepEqual(combine(rows, { status: "current", entries }).entries, rows);
	const item = rows.find((r) => r.id === "opencode");
	assert(item);
	const input = selection(item);
	await assert.rejects(prepare({ ...input, args: [...input.args, "--extra"] }, root), /changed/);
	assert.equal(fetch.mock.callCount(), 0);
	assert.deepEqual((await readdir(root)).toSorted(), bins.toSorted());
	await rename(join(root, "opencode"), join(root, "gone"));
	assert(!(await installedAgents(root)).some((r) => r.id === "opencode"));
});
it("checks every executable candidate in PATH order, skipping non-executable files", async (t) => {
	const first = await fixture(t, ["opencode"]);
	const second = await fixture(t, ["opencode", "gemini"]);
	await writeFile(join(first, "gemini"), "not executable");
	const rows = await installedAgents(`${first}:${second}`);
	assert.equal(rows.find((x) => x.id === "opencode")?.source, join(first, "opencode"));
	assert.equal(rows.find((x) => x.id === "gemini")?.source, join(second, "gemini"));
});
it("offers previously unknown pinned agents, not shortcuts, aliases or arbitrary local executables", async (t) => {
	const root = await fixture(t, ["npm", "new-agent"]);
	const rows = await offers(
		index(agent, ...["claude-acp", "codex-acp", "antigravity-acp", "opencode-v2"].map((id) => ({ ...agent, id }))),
		root,
	);
	assert.equal(rows.length, 1);
	assert.equal(rows[0].entry.state, "install");
	const input = selection(rows[0].entry);
	assert.deepEqual(selectedPlan(input, rows[0]).args, ["acp"]);
	const label = nextLabel(agent.name, [agent.name, "New Agent 2", "New Agent 4"]);
	assert.equal(label, "New Agent 3");
	assert.deepEqual(selectedPlan(selection(rows[0].entry, label), rows[0]).args, ["acp"]);
	assert.throws(() => selectedPlan({ ...input, label: "Another Agent" }, rows[0]));
	for (const patch of [
		{ env: { NODE_OPTIONS: "unsafe" } },
		{ package: "bad@latest" },
		{ package: "bad@2.0.0" },
		{ args: ["other"] },
	]) {
		const [next] = await offers(
			index({ ...agent, distribution: { npx: { ...agent.distribution.npx, ...patch } } }),
			root,
		);
		assert.equal(next.entry.state, "args" in patch ? "install" : "manual");
		assert.throws(() => selectedPlan(input, next), /changed/);
	}
});
it("uses platform-specific binary flags, pins the checksum and never substitutes glibc for musl", async (t) => {
	const root = await fixture(t, []);
	const target = platform;
	const recipe = (sha256?: string) =>
		index({
			...agent,
			distribution: {
				binary: {
					[target]: {
						archive: "https://github.com/example/agent.tar.gz",
						cmd: "./agent",
						args: ["serve"],
						sha256,
					},
				},
			},
		});
	const agents = recipe("a".repeat(64));
	const [row] = await offers(agents, root, target);
	assert.deepEqual(row.plan?.args, ["serve"]);
	assert.equal(
		(await offers(agents, root, target.endsWith("-musl") ? target.slice(0, -5) : target + "-musl"))[0].entry.state,
		"manual",
	);
	assert.equal((await offers(recipe(), root, target))[0].entry.state, "manual");
	const changed = await offers(recipe("b".repeat(64)), root, target);
	assert.throws(() => selectedPlan(selection(row.entry), changed[0]));
});

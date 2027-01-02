import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { sessionRequest } from "../../acp/chat-client.ts";
import { commandOf, machinePipe, customCommand } from "../../acp/machine.ts";
import { modeOf } from "../../provider/server.ts";
import { sessionScope } from "../../provider/worker.ts";
import { ALLOW_ALL, remoteMode, NEVER_ASK } from "../../provider/contract.ts";

it("resolves each executable on the target, outside the checkout", async (t) => {
	const home = await mkdtemp(path.join(tmpdir(), "machine with spaces-"));
	t.after(() => rm(home, { recursive: true, force: true }));
	const bin = path.join(home, ".local/bin");
	const work = path.join(home, "untrusted");
	await mkdir(bin, { recursive: true });
	await mkdir(work);
	for (const file of ["claude", "codex", "agy", "npx"])
		await writeFile(path.join(bin, file), '#!/bin/sh\necho "$PWD|$CLAUDE_CODE_EXECUTABLE|$CODEX_PATH|$*"\n', {
			mode: 0o700,
		});
	await writeFile(path.join(work, "npx"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
	const run = (agent: Parameters<typeof commandOf>[0]) => {
		const [file, ...args] = commandOf(agent);
		return execFileSync(file, args, {
			env: { HOME: home, PATH: "/usr/bin:/bin", SHELL: "/usr/bin/false" },
			cwd: work,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		}).trim();
	};
	assert.equal(run("antigravity"), home + "|||acp");
	assert.equal(
		run("claude"),
		home +
			"|" +
			bin +
			"/claude||--yes --ignore-scripts --prefer-offline @agentclientprotocol/claude-agent-acp@0.119.2",
	);
	assert.equal(
		run("codex"),
		home + "||" + bin + "/codex|--yes --ignore-scripts --prefer-offline @agentclientprotocol/codex-acp@2.17.0",
	);
});

it("never forwards the server environment or falls back when the machine is unavailable", async () => {
	let attempts = 0;
	await assert.rejects(
		machinePipe("claude", async (opts) => {
			attempts++;
			assert.equal(opts.env, undefined);
			assert.deepEqual(opts.argv, commandOf("claude"));
			throw new Error("Offline");
		}),
		/Offline/,
	);
	assert.equal(attempts, 1);
});

it("binds the agent session to its provider and machine as well as its folder", () => {
	const at = { machine: "one", folder: "/project" };
	const id = sessionScope("agent", at);
	assert.equal(sessionScope("agent", { ...at }), id);
	assert.notEqual(sessionScope("agent", { ...at, machine: "two" }), id);
	assert.notEqual(sessionScope("agent", { ...at, folder: "/other" }), id);
	assert.notEqual(sessionScope("other", at), id);
});

it("limits blanket grants to the local machine, preserves chosen modes and resets missing choices", () => {
	for (const [agent, fallback] of [
		["claude", "default"],
		["antigravity", "default"],
		["codex", "read-only"],
	] as const) {
		const modes = [...NEVER_ASK, fallback, "plan"].map((value) => ({ value, name: value }));
		for (const mode of [...NEVER_ASK, "gone"]) assert.equal(modeOf({ agent, mode, modes }), fallback);
		assert.equal(modeOf({ agent, mode: "plan", modes }), "plan");
		assert.equal(remoteMode(agent, ALLOW_ALL), fallback);
		assert.equal(remoteMode(agent, "plan"), "plan");
	}
});

it("disables Claude bypass at startup and gives other adapters no Claude configuration", () => {
	assert.deepEqual(sessionRequest("/project", "claude"), {
		cwd: "/project",
		mcpServers: [],
		_meta: { claudeCode: { options: { allowDangerouslySkipPermissions: false } } },
		configOptions: [{ configId: "mode", value: "default" }],
	});
	for (const agent of ["codex", "antigravity"] as const)
		assert.deepEqual(sessionRequest("/project", agent), { cwd: "/project", mcpServers: [] });
});

it("starts custom ACP in the selected folder with literal arguments and no relative executable lookup", async (t) => {
	const home = await mkdtemp(path.join(tmpdir(), "custom acp-"));
	t.after(() => rm(home, { recursive: true, force: true }));
	const work = path.join(home, "folder with spaces");
	await mkdir(work);
	const bin = path.join(home, ".local/bin");
	await mkdir(bin, { recursive: true });
	const command = "example-agent";
	await writeFile(path.join(bin, command), '#!/bin/sh\nprintf "%s\\n" "$PWD" "$@"\n', { mode: 0o700 });
	await writeFile(path.join(work, command), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
	const args = ["--acp", "a b", "$(false)", '"quote"', "*.ts", "; echo wrong"];
	const run = (name: string) => {
		const [file, ...argv] = customCommand({ command: name, args }, work);
		return execFileSync(file, argv, {
			cwd: work,
			env: { HOME: home, PATH: ".:/bin:/usr/bin", SHELL: "/bin/false" },
			encoding: "utf8",
		})
			.trim()
			.split("\n");
	};
	for (const name of [command, path.join(bin, command)]) assert.deepEqual(run(name), [work, ...args]);
	assert.throws(() => run("./example-agent"), /absolute/);
});

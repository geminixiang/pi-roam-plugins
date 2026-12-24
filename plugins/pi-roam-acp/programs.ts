// How each agent is started on This device: the program people installed, found as their terminal finds it, with its own
// login. Antigravity speaks the protocol itself. Claude Code and Codex speak it through a small adapter, fetched once
// into Pi's data folder without the copies of the programs it would bring along (about 700 MB).
import { execFile } from "node:child_process";
import { access, constants, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { AGENT_TITLES } from "./agents.ts";
import type { AgentName } from "./contract.ts";

const run = promisify(execFile);

export type Program = { readonly file: string; readonly args: readonly string[]; readonly env: Record<string, string> };

type Adapter = { readonly name: string; readonly version: string; readonly entry: string; readonly points: string };

const AGENTS: Readonly<Record<AgentName, { readonly command: string; readonly adapter?: Adapter }>> = {
	claude: {
		command: "claude",
		adapter: {
			name: "@agentclientprotocol/claude-agent-acp",
			version: "0.119.2",
			entry: "dist/index.js",
			points: "CLAUDE_CODE_EXECUTABLE",
		},
	},
	codex: {
		command: "codex",
		adapter: {
			name: "@agentclientprotocol/codex-acp",
			version: "2.17.0",
			entry: "dist/index.js",
			points: "CODEX_PATH",
		},
	},
	antigravity: { command: "agy" },
};

/** What an agent gets of the server's own environment: who and where it is, never Pi's variables or keys. */
const KEPT = [
	"HOME",
	"USER",
	"LOGNAME",
	"SHELL",
	"LANG",
	"LC_ALL",
	"LC_CTYPE",
	"TMPDIR",
	"TZ",
	"SSH_AUTH_SOCK",
] as const;

let shellPath: Promise<string> | undefined;

/** The server's own PATH, then the login shell's, read once: a server started by an app has a bare one. */
function searchPath(): Promise<string> {
	shellPath ??= (async () => {
		const own = process.env.PATH ?? "";
		const usual = [path.join(homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
		let shell = "";
		try {
			const { stdout } = await run(process.env.SHELL ?? "/bin/sh", ["-lic", 'printf "\\n%s" "$PATH"'], {
				timeout: 5_000,
			});
			shell = stdout.split("\n").at(-1) ?? "";
		} catch {
			// A shell that can't be read leaves the usual folders.
		}
		return [...new Set([...own.split(":"), ...shell.split(":"), ...usual])]
			.filter((dir) => path.isAbsolute(dir))
			.join(":");
	})();
	return shellPath;
}

async function find(command: string, dirs: string): Promise<string | undefined> {
	for (const dir of dirs.split(":")) {
		const file = path.join(dir, command);
		try {
			await access(file, constants.X_OK);
			return file;
		} catch {
			// Not here: the next folder.
		}
	}
	return undefined;
}

const fetching = new Map<string, Promise<string>>();

/** The adapter's folder, fetched on its first use; two sessions starting at once fetch it once. */
function adapterDir(adapter: Adapter, dataDir: string, dirs: string): Promise<string> {
	const dir = path.join(dataDir, "geminixiang.acp", `${path.basename(adapter.name)}-${adapter.version}`);
	const known = fetching.get(dir);
	if (known !== undefined) return known;
	const fetched = (async () => {
		const inside = path.join(dir, "node_modules", adapter.name);
		try {
			await access(path.join(inside, adapter.entry));
			return inside;
		} catch {
			// Not fetched yet.
		}
		const npm = await find("npm", dirs);
		if (npm === undefined) throw new Error("npm was not found. Install Node.js, then try again.");
		await mkdir(path.dirname(dir), { recursive: true, mode: 0o700 });
		// Whole or not at all: fetched beside its place, then moved there.
		const fresh = await mkdtemp(`${dir}.`);
		try {
			const args = ["install", "--prefix", fresh, "--ignore-scripts", "--omit=optional", "--no-audit", "--no-fund"];
			await run(npm, [...args, `${adapter.name}@${adapter.version}`], {
				env: { ...process.env, PATH: dirs },
				timeout: 180_000,
			});
			await rm(dir, { recursive: true, force: true });
			await rename(fresh, dir);
		} catch (error) {
			await rm(fresh, { recursive: true, force: true });
			throw error;
		}
		return inside;
	})();
	fetching.set(dir, fetched);
	// A failed fetch is tried again the next time.
	fetched.catch(() => fetching.delete(dir));
	return fetched;
}

/** The program that runs `agent`; throws, in words for people, when it isn't installed. */
export async function programOf(agent: AgentName, dataDir: string): Promise<Program> {
	const { command, adapter } = AGENTS[agent];
	const dirs = await searchPath();
	const file = await find(command, dirs);
	if (file === undefined)
		throw new Error(
			`${AGENT_TITLES[agent]} was not found on this device. Install \`${command}\` and sign in, then try again.`,
		);
	const env: Record<string, string> = { PATH: dirs };
	for (const name of KEPT) if (process.env[name] !== undefined) env[name] = process.env[name];
	if (adapter === undefined) return { file, args: ["acp"], env };
	const dir = await adapterDir(adapter, dataDir, dirs);
	return { file: process.execPath, args: [path.join(dir, adapter.entry)], env: { ...env, [adapter.points]: file } };
}

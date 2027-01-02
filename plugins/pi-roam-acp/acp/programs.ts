import { execFile } from "node:child_process";
import { access, constants, mkdir, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { AGENT_TITLES, COMMANDS } from "./agents.ts";
import type { AgentName } from "./types.ts";

const run = promisify(execFile);

export type Program = { readonly file: string; readonly args: readonly string[]; readonly env: Record<string, string> };

type Adapter = { readonly name: string; readonly version: string; readonly entry: string; readonly points: string };

export const AGENTS: Readonly<Record<AgentName, { readonly adapter?: Adapter }>> = {
	claude: {
		adapter: {
			name: "@agentclientprotocol/claude-agent-acp",
			version: "0.119.2",
			entry: "dist/index.js",
			points: "CLAUDE_CODE_EXECUTABLE",
		},
	},
	codex: {
		adapter: {
			name: "@agentclientprotocol/codex-acp",
			version: "2.17.0",
			entry: "dist/index.js",
			points: "CODEX_PATH",
		},
	},
	antigravity: {},
};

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

function searchPath(): Promise<string> {
	if (shellPath !== undefined) return shellPath;
	const lookup = (async () => {
		const own = process.env.PATH ?? "";
		const usual = [path.join(homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
		let shell = "";
		let succeeded = false;
		try {
			const { stdout } = await run(process.env.SHELL ?? "/bin/sh", ["-lic", 'printf "\\n%s" "$PATH"'], {
				timeout: 5_000,
			});
			shell = stdout.split("\n").at(-1) ?? "";
			succeeded = true;
		} catch {}
		if (!succeeded) shellPath = undefined;
		return [...new Set([...own.split(":"), ...shell.split(":"), ...usual])]
			.filter((dir) => path.isAbsolute(dir))
			.join(":");
	})();
	shellPath = lookup;
	return lookup;
}

export async function find(command: string, dirs: string): Promise<string | undefined> {
	for (const dir of dirs.split(":")) {
		const file = path.join(dir, command);
		try {
			await access(file, constants.X_OK);
			if ((await stat(file)).isFile()) return file;
		} catch {}
	}
	return undefined;
}

const fetching = new Map<string, Promise<string>>();

async function adapterDir(adapter: Adapter, dataDir: string, dirs: string): Promise<string> {
	const dir = path.join(dataDir, "geminixiang.acp", `${path.basename(adapter.name)}-${adapter.version}`);
	const inside = path.join(dir, "node_modules", adapter.name);
	const known = fetching.get(dir);
	if (known !== undefined) {
		const resolved = await known;
		try {
			await access(path.join(resolved, adapter.entry));
			return resolved;
		} catch {
			fetching.delete(dir);
		}
	}
	const fetched = (async () => {
		try {
			await access(path.join(inside, adapter.entry));
			return inside;
		} catch {}
		const npm = await find("npm", dirs);
		if (npm === undefined) throw new Error("npm was not found. Install Node.js, then try again.");
		await mkdir(path.dirname(dir), { recursive: true, mode: 0o700 });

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

	fetched.catch(() => fetching.delete(dir));
	return fetched;
}

export function localEnvironment(dirs: string): Record<string, string> {
	const env: Record<string, string> = { PATH: dirs };
	for (const name of KEPT) if (process.env[name] !== undefined) env[name] = process.env[name];
	return env;
}

export async function programOf(agent: AgentName, dataDir: string): Promise<Program> {
	const { adapter } = AGENTS[agent];
	const command = COMMANDS[agent];
	const dirs = await searchPath();
	const file = await find(command, dirs);
	if (file === undefined)
		throw new Error(
			`${AGENT_TITLES[agent]} was not found on this device. Install \`${command}\` and sign in, then try again.`,
		);
	const env = localEnvironment(dirs);
	if (adapter === undefined) return { file, args: ["acp"], env };
	const dir = await adapterDir(adapter, dataDir, dirs);
	return { file: process.execPath, args: [path.join(dir, adapter.entry)], env: { ...env, [adapter.points]: file } };
}

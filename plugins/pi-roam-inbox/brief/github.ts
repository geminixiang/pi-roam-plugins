import { execFile } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ReadGitHub } from "./github-thread.ts";

const run = promisify(execFile);
const FOLDERS = ["/opt/homebrew/bin", "/usr/local/bin", path.join(homedir(), ".local", "bin"), "/usr/bin", "/bin"];
const TIMEOUT_MS = 60_000;

async function gh(args: readonly string[], signal: AbortSignal | undefined): Promise<string> {
	const PATH = [process.env.PATH ?? "", ...FOLDERS].join(path.delimiter);
	const { stdout } = await run("gh", [...args], {
		env: { ...process.env, PATH },
		maxBuffer: Number.POSITIVE_INFINITY,
		timeout: TIMEOUT_MS,
		...(signal === undefined ? {} : { signal }),
	});
	return stdout;
}

export const readGitHub =
	(signal: AbortSignal | undefined): ReadGitHub =>
	async (address) => {
		const pages: unknown = JSON.parse(await gh(["api", "--paginate", "--slurp", address], signal));
		return Array.isArray(pages) ? pages.flat() : [];
	};

export async function loginOnGitHub(signal: AbortSignal | undefined): Promise<string> {
	return (await gh(["api", "user", "--jq", ".login"], signal)).trim();
}

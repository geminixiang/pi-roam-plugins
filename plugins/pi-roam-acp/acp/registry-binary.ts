import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

export type Binary = { archive: string; cmd: string; sha256: string };
const downloadLimit = 512 * 1024 * 1024;
const binaryLimit = 2 * downloadLimit;
const packed = /\.(?:tar\.gz|tar\.bz2|tgz|tbz2|zip)$/i;
const digest = /^[a-f0-9]{64}$/i;
const installing = new Map<string, Promise<string>>();

function trusted(url: URL, redirect = false) {
	if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return false;
	switch (url.hostname) {
		case "github.com":
		case "gitlab.com":
			return true;
		case "prod.download.cli.kiro.dev":
			return url.pathname.startsWith("/stable/");
		case "downloads.poolside.ai":
			return url.pathname.startsWith("/pool/");
		case "lookaside.facebook.com":
			return url.pathname === "/lookaside/muse/download/";
		case "storage.googleapis.com":
			return url.pathname.startsWith("/antigravity-public/") || (redirect && url.pathname.startsWith("/gitlab-"));
		case "release-assets.githubusercontent.com":
		case "objects.githubusercontent.com":
			return redirect;
		default:
			return false;
	}
}

export function binarySupported(b: Binary): boolean {
	if (
		typeof b?.archive !== "string" ||
		typeof b.cmd !== "string" ||
		typeof b.sha256 !== "string" ||
		!digest.test(b.sha256)
	)
		return false;
	if (
		!b.archive.startsWith("https://") ||
		/[\s\\]|(?:^|\/)\.{1,2}(?:\/|$)|%(?:2e|2f|5c)/i.test(b.archive) ||
		!URL.canParse(b.archive)
	)
		return false;
	const url = new URL(b.archive);
	const member = b.cmd.replace(/^\.\//, "");
	return (
		trusted(url) &&
		member.length <= 512 &&
		member
			.split("/")
			.every((part) => /^[a-z0-9][a-z0-9._+-]{0,126}$/i.test(part) && !part.toLowerCase().endsWith(".app")) &&
		(packed.test(url.pathname) || url.pathname.endsWith(`/${member}`) || url.hostname === "lookaside.facebook.com")
	);
}

async function download(url: URL, signal: AbortSignal) {
	let retried = false;
	for (let hop = 0; hop < 6; hop++) {
		if (!trusted(url, hop > 0)) throw Error("Untrusted ACP download redirect");
		const response = await fetch(url, { redirect: "manual", signal });
		if (response.status === 200 && response.body && Number(response.headers.get("content-length")) <= downloadLimit)
			return response.body;
		await response.body?.cancel();
		const location = response.headers.get("location");
		if ([301, 302, 303, 307, 308].includes(response.status) && location) {
			url = new URL(location, url);
			continue;
		}
		if (!retried && response.status >= 500) {
			retried = true;
			await delay(500, undefined, { signal });
			continue;
		}
		throw Error(`Invalid or oversized ACP download (HTTP ${response.status})`);
	}
	throw Error("Too many ACP download redirects");
}

async function save(source: AsyncIterable<Uint8Array>, file: string, limit: number, signal: AbortSignal) {
	const hash = createHash("sha256");
	let size = 0;
	await pipeline(
		source,
		async function* (chunks) {
			for await (const chunk of chunks) {
				size += chunk.length;
				if (size > limit) throw Error("Oversized ACP asset");
				hash.update(chunk);
				yield chunk;
			}
		},
		createWriteStream(file, { flags: "wx", mode: 0o600 }),
		{ signal },
	);
	if (!size) throw Error("Empty ACP asset");
	return hash.digest("hex");
}

const tar = "/usr/bin/tar";
const env = { PATH: "/usr/bin:/bin", LC_ALL: "C" };
async function extract(archive: string, member: string, file: string, signal: AbortSignal) {
	const { stdout } = await promisify(execFile)(tar, ["-tf", archive], {
		env,
		signal,
		maxBuffer: 256 * 1024,
		killSignal: "SIGKILL",
	});
	const paths = stdout.split("\n").filter(Boolean);
	if (paths.some((path) => path.startsWith("/") || path.includes("\\") || path.split("/").includes("..")))
		throw Error("Unsafe ACP archive path");
	const matches = paths.filter((path) => {
		const clean = path.replace(/^(?:\.\/)+/, "").replace(/\/{2,}/g, "/");
		return clean === member || clean.startsWith(`${member}/`);
	});
	if (matches.length !== 1 || matches[0].replace(/^\.\//, "") !== member)
		throw Error("Missing or duplicate ACP binary");
	const child = spawn(tar, ["-xOf", archive, "--", matches[0]], {
		env,
		signal,
		killSignal: "SIGKILL",
		stdio: ["ignore", "pipe", "ignore"],
	});
	const done = new Promise<void>((resolve, reject) => {
		child.once("error", reject);
		child.once("close", (code) => (code === 0 ? resolve() : reject(Error("ACP extraction failed"))));
	});
	try {
		const [hash] = await Promise.all([save(child.stdout, file, binaryLimit, signal), done]);
		return hash;
	} finally {
		child.kill("SIGKILL");
	}
}

async function cached(dir: string, name: string, pin?: string) {
	const file = join(dir, name);
	const folder = await lstat(dir).catch((error: NodeJS.ErrnoException) => {
		if (error.code !== "ENOENT") throw error;
	});
	if (!folder) return;
	if (!folder.isDirectory()) throw Error("Unsafe ACP binary cache");
	const info = await lstat(file);
	const marker = join(dir, ".sha256");
	const meta = await lstat(marker);
	if (
		!info.isFile() ||
		info.nlink !== 1 ||
		!info.size ||
		info.size > binaryLimit ||
		!(info.mode & 0o100) ||
		!meta.isFile() ||
		meta.size !== 64
	)
		throw Error("Invalid ACP binary cache");
	const hash = createHash("sha256");
	for await (const chunk of createReadStream(file, { end: info.size - 1 })) hash.update(chunk);
	const expected = await readFile(marker, "utf8");
	if ((pin && pin !== expected) || hash.digest("hex") !== expected) throw Error("ACP binary cache checksum mismatch");
	return file;
}

async function install(root: string, dir: string, member: string, b: Binary) {
	const name = basename(member);
	await mkdir(root, { recursive: true, mode: 0o700 });
	if (!(await lstat(root)).isDirectory()) throw Error("Unsafe ACP cache directory");
	const url = new URL(b.archive);
	const raw = !packed.test(url.pathname);
	const hit = await cached(dir, name, raw ? b.sha256.toLowerCase() : undefined);
	if (hit) return hit;
	const stage = await mkdtemp(join(root, ".install-"));
	try {
		const signal = AbortSignal.timeout(180000);
		const file = join(stage, name);
		const archive = raw ? file : join(stage, ".archive");
		const hash = await save(await download(url, signal), archive, downloadLimit, signal);
		if (hash !== b.sha256.toLowerCase()) throw Error("ACP asset SHA-256 mismatch");
		const installed = archive === file ? hash : await extract(archive, member, file, signal);
		if (archive !== file) await rm(archive);
		await writeFile(join(stage, ".sha256"), installed, { mode: 0o600, flag: "wx" });
		await chmod(file, 0o700);
		try {
			await rename(stage, dir);
		} catch (error) {
			const other = await cached(dir, name, installed);
			if (other) return other;
			throw error;
		}
		return join(dir, name);
	} finally {
		await rm(stage, { recursive: true, force: true });
	}
}

export async function installBinary(root: string, b: Binary): Promise<string> {
	if (!isAbsolute(root) || !binarySupported(b)) throw Error("Unsupported ACP registry binary");
	const member = b.cmd.replace(/^\.\//, "");
	const dir = join(root, `${b.sha256.toLowerCase()}-${createHash("sha256").update(member).digest("hex")}`);
	const pending = installing.get(dir);
	if (pending) return pending;
	const task = install(root, dir, member, { ...b });
	installing.set(dir, task);
	try {
		return await task;
	} finally {
		installing.delete(dir);
	}
}

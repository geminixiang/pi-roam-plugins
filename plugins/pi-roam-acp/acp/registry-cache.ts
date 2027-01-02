import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseRegistry, type RegistryAgent } from "./registry-index.ts";

const source = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";
const maxBytes = 1024 * 1024;
const ttl = 60 * 60_000;
type Registry = { agents: RegistryAgent[]; stale: boolean };
const pending = new Map<string, Promise<Registry>>();

function parse(bytes: Uint8Array) {
	return parseRegistry(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
}

async function cached(file: string): Promise<Registry | undefined> {
	try {
		const info = await lstat(file);
		if (!info.isFile() || info.size > maxBytes) return;
		const agents = parse(await readFile(file));
		const age = Date.now() - Math.floor(info.mtimeMs);
		return { agents, stale: age < 0 || age >= ttl };
	} catch {
		return undefined;
	}
}

async function download() {
	const response = await fetch(source, { redirect: "error", signal: AbortSignal.timeout(5_000) });
	if (response.status !== 200 || !response.body || Number(response.headers.get("content-length")) > maxBytes) {
		await response.body?.cancel();
		throw new Error("Unavailable or oversized ACP registry.");
	}
	const bytes = new Uint8Array(maxBytes);
	let size = 0;
	for await (const chunk of response.body) {
		if (size + chunk.byteLength > maxBytes) throw new Error("Oversized ACP registry.");
		bytes.set(chunk, size);
		size += chunk.byteLength;
	}
	return bytes.subarray(0, size);
}

async function load(dir: string): Promise<Registry> {
	await mkdir(dir, { recursive: true, mode: 0o700 });
	if (!(await lstat(dir)).isDirectory()) throw new Error("Unsafe ACP cache directory.");
	const file = join(dir, "registry.json");
	const previous = await cached(file);
	if (previous && !previous.stale) return previous;
	try {
		const bytes = await download();
		const agents = parse(bytes);
		const temp = `${file}.${randomUUID()}`;
		try {
			await writeFile(temp, bytes, { mode: 0o600, flag: "wx" });
			await rename(temp, file);
		} finally {
			await rm(temp, { force: true });
		}
		return { agents, stale: false };
	} catch (cause) {
		if (previous) return previous;
		throw new Error("Could not load the official ACP registry. Try again later.", { cause });
	}
}

export async function loadRegistry(dataDir: string): Promise<Registry> {
	const dir = resolve(dataDir, "geminixiang.acp");
	const current = pending.get(dir);
	if (current) return current;
	const work = load(dir);
	pending.set(dir, work);
	try {
		return await work;
	} finally {
		pending.delete(dir);
	}
}

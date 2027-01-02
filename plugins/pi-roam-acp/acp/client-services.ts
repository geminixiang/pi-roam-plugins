import type * as ACP from "@agentclientprotocol/sdk/unstable";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { constants, realpathSync, statSync } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const maxBytes = 1024 * 1024;

function positive(value: number) {
	if (!Number.isSafeInteger(value) || value < 1) throw Error("Expected a positive integer");
	return value;
}

function inside(folder: string, path: string) {
	const suffix = relative(folder, path);
	return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`);
}

function environment(entries: ACP.EnvVariable[] = []) {
	const env: Record<string, string> = {};
	for (const key of ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "TZ", "SystemRoot"]) {
		const value = process.env[key];
		if (value !== undefined) env[key] = value;
	}
	for (const { name, value } of entries) {
		if (
			!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ||
			name === "__proto__" ||
			typeof value !== "string" ||
			value.includes("\0")
		)
			throw Error("Invalid terminal environment");
		env[name] = value;
	}
	return env;
}

function terminal(request: ACP.CreateTerminalRequest, cwd: string) {
	const { command, args = [], outputByteLimit } = request;
	if (!command.trim() || !Array.isArray(args) || !args.every((arg) => typeof arg === "string"))
		throw Error("Invalid terminal command");
	const limit = Math.min(positive(outputByteLimit ?? maxBytes), maxBytes);
	const groups = process.platform !== "win32";
	const child = spawn(command, args, {
		cwd,
		env: environment(request.env),
		detached: groups,
		stdio: ["ignore", "pipe", "pipe"],
		shell: false,
	});
	let exited = false;
	function kill() {
		if (exited || child.pid === undefined) return;
		try {
			if (groups) process.kill(-child.pid, "SIGKILL");
			else child.kill("SIGKILL");
		} catch {
			child.kill("SIGKILL");
		}
	}
	child.once("exit", () => {
		if (groups) kill();
		exited = true;
	});
	let status: ACP.TerminalExitStatus | undefined;
	const finished = new Promise<ACP.TerminalExitStatus>((resolveExit) => {
		child.once("close", (exitCode, signal) => {
			status = { exitCode, signal };
			resolveExit(status);
		});
	});
	let bytes = 0;
	const ring = Buffer.alloc(limit);
	function append(text: string) {
		const chunk = Buffer.from(text);
		bytes += chunk.length;
		const retained = chunk.subarray(-limit);
		const start = (bytes - retained.length) % limit;
		const written = retained.copy(ring, start);
		if (written < retained.length) retained.copy(ring, 0, written);
	}
	child.stdout.setEncoding("utf8").on("data", append);
	child.stderr.setEncoding("utf8").on("data", append);
	function output(): ACP.TerminalOutputResponse {
		const offset = bytes % limit;
		const tail =
			bytes <= limit ? ring.subarray(0, bytes) : Buffer.concat([ring.subarray(offset), ring.subarray(0, offset)]);
		let start = 0;
		while (start < tail.length && (tail[start] & 192) === 128) start++;
		const omitted = bytes - tail.length + start;
		return {
			truncated: omitted > 0,
			...(omitted ? { _meta: { omittedBytes: omitted } } : {}),
			output: tail.toString("utf8", start),
			...(status ? { exitStatus: status } : {}),
		};
	}
	return { kill, output, finished, started: once(child, "spawn") };
}

export type ClientServices = ReturnType<typeof clientServices>;
export function clientServices(folder: string) {
	if (!isAbsolute(folder)) throw Error("Expected an absolute workspace path");
	const root = realpathSync.native(folder);
	const identity = statSync(root);
	if (!identity.isDirectory()) throw Error("Expected a workspace directory");
	let session: string | undefined;
	let generation = 0;
	const terminals = new Map<string, ReturnType<typeof terminal>>();
	function check(id: string, signal?: AbortSignal, expected = generation) {
		signal?.throwIfAborted();
		if (generation !== expected || !session || id !== session) throw Error("ACP session not active");
		return generation;
	}
	async function directory(path: string) {
		if (!isAbsolute(path) || path.split(sep).includes("..") || !(inside(folder, path) || inside(root, path)))
			throw Error("Outside workspace");
		const actual = await realpath(path);
		const current = await lstat(root);
		if (
			!inside(root, actual) ||
			identity.dev !== current.dev ||
			identity.ino !== current.ino ||
			!(await lstat(actual)).isDirectory()
		)
			throw Error("Outside workspace");
		return actual;
	}
	async function file(request: ACP.ReadTextFileRequest | ACP.WriteTextFileRequest, signal?: AbortSignal) {
		const { path, sessionId } = request;
		const active = check(sessionId, signal);
		if (!isAbsolute(path) || resolve(path) === root || [".", ".."].includes(basename(path)))
			throw Error("Invalid workspace file");
		const parent = await directory(dirname(path));
		const target = join(parent, basename(path));
		const write = "content" in request;
		const before = await lstat(target).catch((error: NodeJS.ErrnoException) => {
			if (!write || error.code !== "ENOENT") throw error;
		});
		if (before && (!before.isFile() || before.nlink !== 1)) throw Error("Not a regular workspace file");
		check(sessionId, signal, active);
		const mode = write ? constants.O_WRONLY : constants.O_RDONLY;
		const create = before ? 0 : constants.O_CREAT | constants.O_EXCL;
		const handle = await open(target, mode | create | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
		try {
			const stat = await handle.stat();
			if (
				!stat.isFile() ||
				stat.nlink !== 1 ||
				(before && (before.dev !== stat.dev || before.ino !== stat.ino)) ||
				(await directory(parent)) !== parent
			)
				throw Error("Workspace file changed");
			check(sessionId, signal, active);
			if (write) {
				await handle.truncate(0);
				await handle.writeFile(request.content);
				return "";
			}
			if (stat.size > maxBytes) throw Error(`File exceeds ${maxBytes} bytes`);
			const buffer = Buffer.alloc(stat.size + 1);
			let length = 0;
			while (length < buffer.length) {
				const { bytesRead } = await handle.read(buffer, length, buffer.length - length);
				if (!bytesRead) break;
				length += bytesRead;
			}
			if (length !== stat.size) throw Error("Workspace file changed");
			check(sessionId, signal, active);
			return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, length));
		} finally {
			await handle.close();
		}
	}
	function lookup(request: ACP.TerminalOutputRequest, signal?: AbortSignal) {
		check(request.sessionId, signal);
		const task = terminals.get(request.terminalId);
		if (!task) throw Error("Unknown ACP terminal");
		return task;
	}
	return {
		bind(id: string) {
			if (!id || session) throw Error("Invalid ACP session binding");
			session = id;
		},
		close() {
			session = undefined;
			generation++;
			for (const task of terminals.values()) task.kill();
			terminals.clear();
		},
		async readTextFile(request: ACP.ReadTextFileRequest, signal?: AbortSignal): Promise<ACP.ReadTextFileResponse> {
			const start = positive(request.line ?? 1) - 1;
			const limit = request.limit == null ? undefined : positive(request.limit);
			const text = await file({ sessionId: request.sessionId, path: request.path }, signal);
			if (!start && limit === undefined) return { content: text };
			const lines = text.split(/(?<=\n)/);
			return { content: lines.slice(start, limit === undefined ? undefined : start + limit).join("") };
		},
		async writeTextFile(request: ACP.WriteTextFileRequest, signal?: AbortSignal): Promise<ACP.WriteTextFileResponse> {
			if (typeof request.content !== "string" || Buffer.byteLength(request.content) > maxBytes)
				throw Error(`Expected text up to ${maxBytes} bytes`);
			await file(request, signal);
			return {};
		},
		async createTerminal(
			request: ACP.CreateTerminalRequest,
			signal?: AbortSignal,
		): Promise<ACP.CreateTerminalResponse> {
			const active = check(request.sessionId, signal);
			const cwd = await directory(request.cwd ?? root);
			check(request.sessionId, signal, active);
			if (terminals.size >= 16) throw Error("Release a terminal before creating another");
			const terminalId = randomUUID();
			const task = terminal(request, cwd);
			terminals.set(terminalId, task);
			try {
				await task.started;
				check(request.sessionId, signal, active);
				return { terminalId };
			} catch (error) {
				terminals.delete(terminalId);
				task.kill();
				throw error;
			}
		},
		async terminalOutput(request: ACP.TerminalOutputRequest, signal?: AbortSignal) {
			return lookup(request, signal).output();
		},
		async killTerminal(request: ACP.KillTerminalRequest, signal?: AbortSignal): Promise<ACP.KillTerminalResponse> {
			lookup(request, signal).kill();
			return {};
		},
		async releaseTerminal(
			request: ACP.ReleaseTerminalRequest,
			signal?: AbortSignal,
		): Promise<ACP.ReleaseTerminalResponse> {
			const task = lookup(request, signal);
			terminals.delete(request.terminalId);
			task.kill();
			await task.finished;
			return {};
		},
		async waitForTerminalExit(
			request: ACP.WaitForTerminalExitRequest,
			signal?: AbortSignal,
		): Promise<ACP.WaitForTerminalExitResponse> {
			const task = lookup(request, signal);
			const active = generation;
			signal?.addEventListener("abort", task.kill, { once: true });
			try {
				const result = await task.finished;
				check(request.sessionId, signal, active);
				return result;
			} finally {
				signal?.removeEventListener("abort", task.kill);
			}
		},
	};
}

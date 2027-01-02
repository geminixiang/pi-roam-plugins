import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

export type Delivery = { seq: number; event: Record<string, unknown> };
const exact = { source: "github", type: "com.github.notification" };
const rules = [{ level: "low", filter: { exact } }];

function subscription(name: string) {
	if (!/^matrix-github-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(name))
		throw Error("Invalid Matrix GitHub subscription");
	return `/subscriptions/${name}`;
}

function socketPath() {
	let dir = process.env.PI_CODING_AGENT_DIR || "~/.pi/agent";
	if (dir === "~" || dir.startsWith("~/")) dir = join(homedir(), dir.slice(2));
	if (/^file:/i.test(dir)) {
		const url = new URL(dir);
		if (!dir.startsWith("file://") || url.search || url.hash || url.pathname.startsWith("//"))
			throw Error("Invalid mgrd profile");
		dir = fileURLToPath(url);
	}
	const profile = realpathSync.native(dir);
	const hash = createHash("sha256").update(profile).digest("hex").slice(0, 32);
	return join("/tmp", `mgrd-${process.geteuid!()}`, `mgrd-${hash}.sock`);
}

function call(method: "PUT" | "GET" | "POST" | "DELETE", path: string, signal: AbortSignal, body?: unknown) {
	return new Promise<{ status: number; data: unknown }>((resolve, reject) => {
		const sent = request(
			{
				socketPath: socketPath(),
				method,
				path,
				agent: false,
				signal: path.endsWith("/events") ? signal : AbortSignal.any([signal, AbortSignal.timeout(10000)]),
				headers: {
					...(body !== undefined && { "Content-Type": "application/json" }),
					...(method === "PUT" && { "If-None-Match": "*" }),
				},
			},
			(response) => {
				const status = response.statusCode ?? 0;
				const chunks: Buffer[] = [];
				response.on("data", (chunk: Buffer) => chunks.push(chunk));
				response.on("error", reject);
				response.on("end", () => {
					try {
						resolve({
							status,
							data: status === 200 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined,
						});
					} catch {
						reject(Error("Invalid mgrd response"));
					}
				});
			},
		);
		sent.on("error", reject);
		sent.end(JSON.stringify(body));
	});
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function probe(signal: AbortSignal): Promise<boolean> {
	try {
		const { data } = await call("GET", "/", signal);
		return (
			record(data) &&
			typeof data.code === "string" &&
			!!data.code &&
			typeof data.started === "string" &&
			Number.isFinite(Date.parse(data.started))
		);
	} catch {
		signal.throwIfAborted();
		return false;
	}
}

async function verify(path: string, signal: AbortSignal, allowMissing = false) {
	const { status, data } = await call("GET", `${path}/rules`, signal);
	if (status === 404 && allowMissing) return false;
	if (status !== 200) throw Error(`mgrd rules: ${status}`);
	if (!isDeepStrictEqual(data, rules)) throw Error("Unexpected mgrd subscription rules");
	return true;
}

export async function subscribe(name: string, signal: AbortSignal): Promise<void> {
	const path = subscription(name);
	const { status } = await call("PUT", `${path}/rules`, signal, rules);
	if (status === 412) await verify(path, signal);
	else if (status !== 204) throw Error(`mgrd subscribe: ${status}`);
}

export async function pull(name: string, signal: AbortSignal): Promise<Delivery[]> {
	const path = subscription(name);
	await verify(path, signal);
	const { status, data } = await call("GET", `${path}/events`, signal);
	if (status !== 200) throw Error(`mgrd pull: ${status}`);
	if (!record(data) || !Array.isArray(data.events) || !data.events.length) throw Error("Invalid mgrd batch");
	let last = 0;
	return data.events.map((row: unknown) => {
		if (
			!record(row) ||
			typeof row.seq !== "number" ||
			!Number.isSafeInteger(row.seq) ||
			row.seq <= last ||
			row.level !== "low"
		)
			throw Error("Invalid mgrd delivery");
		const { seq, event } = row;
		if (
			!record(event) ||
			event.specversion !== "1.0" ||
			event.source !== exact.source ||
			event.type !== exact.type ||
			typeof event.id !== "string" ||
			!event.id
		)
			throw Error("Unexpected mgrd event");
		last = seq;
		return { seq, event };
	});
}

export async function ack(name: string, seq: number, signal: AbortSignal): Promise<void> {
	if (!Number.isSafeInteger(seq) || seq < 1) throw Error("Invalid mgrd sequence");
	const path = subscription(name);
	await verify(path, signal);
	const { status } = await call("POST", `${path}/ack`, signal, { seq });
	if (status !== 204) throw Error(`mgrd ack: ${status}`);
}

export async function remove(name: string, signal: AbortSignal): Promise<void> {
	const path = subscription(name);
	if (!(await verify(path, signal, true))) return;
	const { status } = await call("DELETE", path, signal);
	if (status !== 204 && status !== 404) throw Error(`mgrd remove: ${status}`);
}

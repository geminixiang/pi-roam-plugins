import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { request } from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { type CloudEvent, isCloudEvent, isRecord } from "./cloud-event.ts";

export type Delivery = { readonly seq: number; readonly event: CloudEvent };
type Answer = { readonly status: number; readonly body: string };

const EVERYTHING = [{ level: "low", filter: { prefix: { specversion: "" } } }];

const shortHash = (text: string, length: number) => createHash("sha256").update(text).digest("hex").slice(0, length);

export const subscriptionOf = (dataDir: string) => `/subscriptions/pi-roam-${shortHash(dataDir, 8)}`;

function socketPath(): string {
	const profile = realpathSync.native(process.env.PI_CODING_AGENT_DIR ?? path.join(homedir(), ".pi", "agent"));
	return path.join("/tmp", `mgrd-${process.geteuid?.() ?? ""}`, `mgrd-${shortHash(profile, 32)}.sock`);
}

function call(
	method: "GET" | "POST" | "PUT",
	target: string,
	signal: AbortSignal | undefined,
	body?: { readonly type: string; readonly value: unknown },
	headers: Readonly<Record<string, string>> = {},
): Promise<Answer> {
	return new Promise((resolve, reject) => {
		const sent = request(
			{
				socketPath: socketPath(),
				method,
				path: target,
				...(signal === undefined ? {} : { signal }),
				headers: { ...headers, ...(body === undefined ? {} : { "content-type": body.type }) },
			},
			(response) => {
				const chunks: Buffer[] = [];
				response.on("data", (chunk: Buffer) => chunks.push(chunk));
				response.on("end", () =>
					resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }),
				);
				response.on("error", reject);
			},
		);
		sent.on("error", reject);
		sent.end(body === undefined ? undefined : JSON.stringify(body.value));
	});
}

const json = (value: unknown) => ({ type: "application/json", value });

function expectStatus({ status }: Answer, ...allowed: readonly number[]): void {
	if (!allowed.includes(status)) throw new Error(`mgrd answered ${status}`);
}

export async function subscribe(subscription: string, signal: AbortSignal | undefined): Promise<void> {
	const made = await call("PUT", `${subscription}/rules`, signal, json(EVERYTHING), { "if-none-match": "*" });
	expectStatus(made, 204, 412);
}

export async function pull(subscription: string, signal: AbortSignal | undefined): Promise<readonly Delivery[]> {
	const answer = await call("GET", `${subscription}/events`, signal);
	expectStatus(answer, 200);
	const given: unknown = JSON.parse(answer.body);
	if (!isRecord(given) || !Array.isArray(given.events)) throw new Error("mgrd answered no events");
	return given.events.map((row: unknown) => {
		if (!isRecord(row) || !Number.isSafeInteger(row.seq) || !isCloudEvent(row.event))
			throw new Error("mgrd answered an event that is no CloudEvent");
		return { seq: Number(row.seq), event: row.event };
	});
}

export async function acknowledge(subscription: string, seq: number, signal: AbortSignal | undefined): Promise<void> {
	expectStatus(await call("POST", `${subscription}/ack`, signal, json({ seq })), 204);
}

export async function publish(event: CloudEvent, signal: AbortSignal | undefined): Promise<void> {
	expectStatus(
		await call("POST", "/events", signal, { type: "application/cloudevents+json", value: event }),
		200,
		201,
	);
}

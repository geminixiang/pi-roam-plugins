import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { ack, probe, pull, remove, subscribe } from "../github-source.ts";

const name = `matrix-github-${randomUUID()}`;
const subscription = `/subscriptions/${name}`;
const exact = { source: "github", type: "com.github.notification" };
const rules = [{ level: "low", filter: { exact } }];
const event = {
	specversion: "1.0",
	...exact,
	id: "71:2026-02-18T10:30:00Z",
	subject: "fixture/example",
	time: "2026-02-18T10:30:00Z",
	reason: "review_requested",
	data: { notification: "71", title: "範例" },
};
const row = { seq: 5, level: "low", event };

test(
	"a profile-local mgrd only delivers and acknowledges the dedicated GitHub stream",
	{ skip: process.platform === "win32", timeout: 10000 },
	async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "matrix-source-"));
		const before = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = pathToFileURL(dir).href;
		const hash = createHash("sha256")
			.update(await realpath(dir))
			.digest("hex")
			.slice(0, 32);
		const parent = join("/tmp", `mgrd-${process.geteuid!()}`);
		const socket = join(parent, `mgrd-${hash}.sock`);
		const calls: string[] = [];
		let stored: unknown;
		let batch: unknown;
		const polling = Promise.withResolvers<void>();
		const closed = Promise.withResolvers<void>();
		const server = createServer(async (req, res) => {
			const path = `${req.method} ${req.url}`;
			calls.push(path);
			let raw = "";
			for await (const chunk of req) raw += chunk;
			const reply = (status: number, body?: unknown) => res.writeHead(status).end(JSON.stringify(body));
			if (path === "GET /") return reply(200, { code: "fixture", started: "2026-02-18T10:30:00Z" });
			if (path === `PUT ${subscription}/rules`) {
				assert.equal(req.headers["if-none-match"], "*");
				assert.equal(req.headers["content-type"], "application/json");
				assert.deepEqual(JSON.parse(raw), rules);
				if (stored) return reply(412);
				stored = rules;
				return reply(204);
			}
			if (path === `GET ${subscription}/rules`) return stored ? reply(200, stored) : reply(404);
			if (path === `GET ${subscription}/events`) {
				if (batch) return reply(200, { events: batch });
				res.once("close", () => closed.resolve());
				polling.resolve();
				return;
			}
			if (path === `POST ${subscription}/ack`) {
				assert.equal(req.headers["content-type"], "application/json");
				return reply(raw === JSON.stringify({ seq: row.seq }) ? 204 : 400);
			}
			if (path === `DELETE ${subscription}`) {
				stored = undefined;
				return reply(204);
			}
			return reply(405);
		});
		t.after(async () => {
			if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = before;
			server.closeAllConnections();
			if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
			await rm(dir, { recursive: true, force: true });
		});
		await mkdir(parent, { recursive: true, mode: 0o700 });
		const signal = AbortSignal.timeout(5000);
		assert.equal(await probe(signal), false);
		server.listen(socket);
		await once(server, "listening");
		assert.equal(await probe(signal), true);
		for (const invalid of ["manager", "matrix-github-manager", name + "/../other", name + "?x"]) {
			await assert.rejects(subscribe(invalid, signal));
			await assert.rejects(remove(invalid, signal));
			await assert.rejects(pull(invalid, signal));
			await assert.rejects(ack(invalid, 1, signal));
		}
		assert.deepEqual(calls, ["GET /"]);
		await subscribe(name, signal);
		await subscribe(name, signal);
		const next = {
			...row,
			seq: 9,
			event: { ...event, id: `72:${event.time}`, data: { ...event.data, notification: "72" } },
		};
		batch = [row, next];
		const expected = [
			{ seq: 5, event },
			{ seq: 9, event: next.event },
		];
		assert.deepEqual(await pull(name, signal), expected);
		assert.deepEqual(await pull(name, signal), expected);
		assert.ok(!calls.some((c) => c.includes("/ack")));
		await ack(name, 5, signal);
		await assert.rejects(ack(name, 999, signal), /400/);
		await assert.rejects(ack(name, 0, signal), /sequence/);
		for (const bad of [
			{ ...row, seq: NaN },
			{ ...row, level: "urgent" },
			{ ...row, event: { ...event, source: "other" } },
			{ ...row, event: { ...event, type: "com.github.connected" } },
			{ ...row, event: { ...event, id: "" } },
		]) {
			batch = [bad];
			await assert.rejects(pull(name, signal));
		}
		batch = [row, { ...next, event: { ...next.event, source: "other" } }];
		await assert.rejects(pull(name, signal), /Unexpected mgrd event/);
		batch = [next, row];
		await assert.rejects(pull(name, signal));
		stored = [...rules, { level: "low", filter: { prefix: { source: "" } } }];
		const start = calls.length;
		for (const op of [subscribe, pull, remove]) await assert.rejects(op(name, signal), /rules/);
		await assert.rejects(ack(name, 5, signal), /rules/);
		assert.ok(calls.slice(start).every((c) => c.endsWith("/rules")));
		stored = rules;
		batch = undefined;
		const cancel = new AbortController();
		const pending = pull(name, cancel.signal);
		await polling.promise;
		cancel.abort();
		await assert.rejects(pending, { name: "AbortError" });
		await closed.promise;
		await remove(name, signal);
		await remove(name, signal);
		await assert.rejects(pull(name, signal), /404/);
		assert.equal(calls.filter((c) => c.startsWith("DELETE")).length, 1);
		assert.equal(calls.filter((c) => c.startsWith("PUT")).length, 3);
	},
);

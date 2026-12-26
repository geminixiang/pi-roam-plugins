import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	type TestServer,
} from "@earendil-works/pi-roam/v1/testing";
import { BriefStore } from "../../brief/store.ts";
import { EventStore } from "../../events/store.ts";

it(
	"coalesces a burst from the event store, skips duplicate input and resumes after restart",
	{ timeout: 55000 },
	async () => {
		const profile = await mkdtemp(join(tmpdir(), "inbox-d-"));
		const env = process.env.PI_CODING_AGENT_DIR;
		const path = process.env.PATH;
		process.env.PI_CODING_AGENT_DIR = profile;
		process.env.PATH = `${profile}:${path}`;
		let server: TestServer | undefined;
		try {
			const url = "https://github.com/example/project/issues/88";
			const feed = join(profile, "fixture");
			await writeFile(
				join(profile, "gh"),
				`#!/bin/sh
if [ "$2" = user ]; then echo ann; exit 0; fi
case "$4" in
 repos/example/project/issues/88) cat "${feed}" ;;
 repos/example/project/issues/88/comments*) echo '[[{"body":"I will verify","user":{"login":"ann"},"created_at":"2026-01-01"}]]' ;;
 repos/example/project/issues/88/timeline*) echo '[[]]' ;;
 *) exit 1 ;;
esac\n`,
				{ mode: 0o700 },
			);
			const version = (n: number) =>
				writeFile(
					feed,
					JSON.stringify([
						{ title: "Import", user: { login: "ann" }, updated_at: String(n), comments: 1, state: "open" },
					]),
				);
			await version(1);
			let t = await testServer(
				{ plugins: [TEST_MODEL_PROVIDER, new URL("../..", import.meta.url).pathname] },
				context,
			);
			server = t;
			const by = await owner(t, context);
			const workspace = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			const initial = {
				attention: "act",
				work: "ongoing",
				event: "claimed",
				owner: "ann",
				evidence: "I will verify",
				because: "assigned",
				todo: "verify",
				summary: "pending",
				limits: [],
				decisions: [],
				promises: [
					{ owner: "ann", action: "verify", quote: "I will verify", acceptance: "logs", followUp: "Friday" },
				],
			};
			const provider = await testModelProvider(
				t,
				{
					workspace,
					by,
					script: [
						JSON.stringify(initial),
						JSON.stringify({ ...initial, todo: "second", promises: [] }),
						JSON.stringify({ ...initial, todo: "unexpected" }),
					],
				},
				context,
			);
			const put = (seq: number, n: number) =>
				t.host.root(async (ctx) => {
					const events = await ctx.get(EventStore, {});
					await events.keep(
						{
							rows: Array.from({ length: n }, (_, i) => ({
								seq: seq + i,
								event: JSON.stringify({
									source: "github",
									specversion: "1.0",
									id: String(seq + i),
									type: "notification",
									data: { url: `${url}#issuecomment-${i}` },
								}),
							})),
						},
						ctx,
					);
				}, context);
			const wait = async (seq: number) => {
				for (let i = 0; i < 65; i++) {
					const seen = await t.host.root(async (ctx) => {
						const store = await ctx.get(BriefStore, {});
						if ((await store.seqOf({ url }, ctx)).seq !== seq) return undefined;
						return (await store.recall({ url }, ctx)).prior;
					}, context);
					if (seen) return seen;
					await delay(200);
				}
				return assert.fail(`waiting for ${seq}`);
			};
			await put(1, 500);
			await t.host.root(
				async (ctx) => (await ctx.get(BriefStore, {})).change({ reader: { provider, model: "faux-1" } }, ctx),
				context,
			);
			const first = await wait(500);
			assert.equal(first.brief.todo, "verify");
			await put(501, 1);
			const duplicate = await wait(501);
			assert.deepEqual(first.memory, duplicate.memory);
			t = await t.restart(context);
			server = t;
			await version(2);
			await put(502, 1);
			const final = await wait(502);
			assert.equal(final.memory.conversation, first.memory.conversation);
			assert.equal(final.brief.todo, "second");
			await t.host.root(async (ctx) => {
				const store = await ctx.get(BriefStore, {});
				assert.equal(store.digest.value[0]?.attention, "act");
			}, context);
			assert.deepEqual(final.memory.notes.promises, initial.promises);
		} finally {
			await server?.close(context);
			if (env === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = env;
			if (path === undefined) delete process.env.PATH;
			else process.env.PATH = path;
			await rm(profile, { recursive: true, force: true });
		}
	},
);

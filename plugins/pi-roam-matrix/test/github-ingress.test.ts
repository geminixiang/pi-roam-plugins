import { client } from "../client.ts";
import { empty, route } from "../routing.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as ctx, defineFacet, until } from "@earendil-works/pi-roam/v1";
import { owner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { localOwner } from "../bridges.ts";
import { GitHubSource, type SourceView } from "../github.ts";
import { notice } from "../github-notice.ts";
import { serveGitHub } from "../github-server.ts";

const room = "!github:matrix.localhost";
const time = "2026-12-30T12:30:00Z";
const event = {
	id: `77:${time}`,
	source: "github",
	type: "com.github.notification",
	specversion: "1.0",
	subject: "sample/team",
	time,
	reason: "review_requested",
	mentionsme: true,
	data: {
		kind: "PullRequest",
		notification: "77",
		title: "Review this one",
		url: "https://github.com/sample/team/pull/12",
		secret: "never forward this",
	},
};

test("only the notification reference goes to Matrix and the transaction identifies its destination", () => {
	const item = notice(room, event);
	assert.equal(item.content.msgtype, "m.notice");
	assert.deepEqual(item.content["m.mentions"], { user_ids: [localOwner] });
	assert.equal(item.txn, notice(room, structuredClone(event)).txn);
	assert.notEqual(item.txn, notice("!other", event).txn);
	assert(!JSON.stringify(item).includes("never forward"));
	const note = notice(room, {
		...event,
		mentionsme: false,
		data: { notification: "77", kind: "Discussion", url: "https://example.org/bad" },
	});
	assert.match(note.content.body, /https:\/\/github.com\/notifications/);
	assert(!note.content.body.includes("example.org"));
	assert.deepEqual(note.content["m.mentions"], {});
	for (const patch of [{ source: "other" }, { type: "other" }, { subject: "../bad" }, { id: "wrong" }])
		assert.throws(() => notice(room, { ...event, ...patch }));
});

test("requires owner enable, resumes after restart without creating a new subscription, acknowledges only after delivery and cancels on disable", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "mxgithub-"));
	const previous = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = root;
	t.after(async () => {
		if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previous;
		await rm(root, { recursive: true, force: true });
	});
	const names: string[] = [];
	const sent: string[] = [];
	const removed: string[] = [];
	let account = "first";
	let acks = 0;
	let polls = 0;
	let interrupts = 0;
	let restarted = false;
	const waiting = Promise.withResolvers<void>();
	const facet = defineFacet((host) =>
		serveGitHub(host, {
			login: () => async () => ({ user: localOwner, account, token: "mock", ca: "mock" }),
			probe: async () => true,
			subscribe: async (name) => {
				names.push(name);
			},
			remove: async (name) => {
				removed.push(name);
			},
			ensureRoom: async () => room,
			pull: async (name, signal) => {
				polls++;
				assert.equal(name, names.at(-1));
				if (!acks) return [{ seq: 10, event }];
				waiting.resolve();
				return new Promise((_, reject) => {
					signal.throwIfAborted();
					signal.addEventListener(
						"abort",
						() => {
							interrupts++;
							reject(signal.reason);
						},
						{ once: true },
					);
				});
			},
			sendNotice: async (_auth, _tag, id, txn) => {
				assert.equal(id, room);
				sent.push(txn);
				return "$event";
			},
			ack: async (_name, seq) => {
				assert.equal(sent.length, 1);
				assert.equal(seq, 10);
				if (!restarted) throw Error("mock lost ack");
				acks++;
			},
		}),
	);
	let server = await testServer({ facets: [{ name: "geminixiang.matrix", facet }] }, ctx);
	try {
		const me = await owner(server, ctx);
		const guest = await server.client(await person(server, { name: "guest" }, ctx), ctx);
		await assert.rejects(guest.root(async (h) => h.get(GitHubSource, {}), ctx));
		async function phase(expected: SourceView["phase"], enabled?: boolean) {
			const page = await server.client(me, ctx);
			return page.root(async (h) => {
				const api = await h.get(GitHubSource, {});
				if (enabled !== undefined) await api.change({ enabled }, h);
				return until(api.view, (value) => value.phase === expected, within(expected, h));
			}, ctx);
		}
		await phase("off");
		assert.deepEqual(names, []);
		assert.equal(polls, 0);
		const lost = await phase("error", true);
		assert.equal(lost.room, room);
		assert.ok(lost.last);
		assert.equal(acks, 0);
		assert(!lost.error.includes("mock"));
		await server.stop(ctx);
		restarted = true;
		server = await server.restart(ctx);
		await phase("waiting");
		await waiting.promise;
		assert.equal(acks, 1);
		assert.equal(names.length, 1);
		assert.equal(sent.length, 1);
		await phase("off", false);
		assert.deepEqual(removed, names);
		assert.equal(interrupts, 1);
		account = "second";
		await phase("waiting", true);
		assert.equal(names.length, 2);
		assert.notEqual(names[0], names[1]);
		await phase("off", false);
		assert.deepEqual(removed, names);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(ctx);
	}
});

test("GitHub notices enter the same Matrix sync, mention and repository filters as room messages", async () => {
	const { content } = notice(room, event);
	const message = { event_id: "$notice", sender: localOwner, type: "m.room.message", content };
	const reader = client(
		{ origin: "https://example.invalid", rooms: [room], session: "session", token: "fixture", user: localOwner },
		"session",
		async () =>
			Response.json({ next_batch: "next", rooms: { join: { [room]: { timeline: { events: [message] } } } } }),
	);
	const { events } = await reader.poll("before");
	assert.equal(events.length, 1);
	const queue = empty();
	const rule = {
		id: "github",
		session: "session",
		conversation: "main",
		account: "matrix",
		grant: "room-grant",
		room,
		since: 0,
		keyword: "sample/team",
		mode: "wake" as const,
		mentioned: true,
	};
	queue.rules.push(rule, { ...rule, id: "other", keyword: "unrelated/repo" });
	assert.equal(route(queue, queue.rules, events).length, 1);
	assert.deepEqual(queue.items[0].rules, ["github"]);
	assert.equal(route(queue, queue.rules, events).length, 0);
	assert.doesNotMatch(JSON.stringify(queue.items), /Review this one/);
});

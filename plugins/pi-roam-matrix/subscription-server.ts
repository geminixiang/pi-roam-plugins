import type { GitHubBinding } from "./github-server.ts";
import { RuleInfo } from "./agent-rules.ts";
import { arr, evolve } from "@earendil-works/pi-roam/v1";
import { Traffic } from "./flow.ts";
import { activity, summarize, ruleInfo } from "./flow-summary.ts";
import { trustedGrants } from "./trust-store.ts";
import { ownerOnlyGrant, trusted, virtual, expand, covers } from "./scope.ts";
import {
	allow,
	query,
	until,
	constant,
	contribute,
	deny,
	forbidden,
	json,
	method,
	oneOf,
	obj,
	str,
	sleep,
	type Context,
	type Ctx,
	type FacetHost,
	type PiRoamPrincipal,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";
import { access, caller } from "./access.ts";
import { type Grant } from "./grants-server.ts";
import { verifiedEdit, type Message } from "./client.ts";
import { Subscriptions, type Subscribe } from "./subscriptions.ts";
import { Rule, Queue, empty, route, valid, prune, key, acknowledge, type Delivery } from "./routing.ts";

const rows = matrix.table("delivery-queue", {
	version: 1,
	columns: { name: str(), queue: json(Queue, { version: 1 }) },
	key: ["name"],
});
const row = { name: "matrix" };
const wakeJob = matrix.job("wake", {
	version: 1,
	args: obj({ request: str() }),
	result: obj({}),
	persist: { resume: "rerun" },
});
const destination = { session: str(), conversation: str() };
const item = obj({ ...destination, id: str() });
const StoreV1 = matrix.local("subscription-store", {
	version: 1,
	params: {},
	members: {
		snapshot: method(obj({}), Queue),
		add: method(obj({ rule: Rule, cursor: str() }), Rule),
		remove: method(item),
		opened: method(item),
		ack: method(obj({ ...destination, id: str(), outcome: oneOf("notNeeded", "followUp", "needsHuman") })),
	},
});
const StoreV2 = evolve(StoreV1, (edit) => edit.addState("traffic", Traffic));
export const Store = evolve(StoreV2, (edit) => edit.addState("ruleInfo", arr(RuleInfo)));
export function subscription(session: string, conversation: string, g: Grant, args: Static<typeof Subscribe>) {
	const { room, sender, mentioned, keyword, mode = "wake" } = args;
	const id = key(session, conversation, g.id, sender ?? "", String(mentioned ?? false), keyword ?? "", mode);
	const rule: Rule = {
		id,
		session,
		conversation,
		account: g.account,
		grant: g.id,
		room,
		mode,
		since: Date.now(),
		...(sender ? { sender } : {}),
		...(mentioned ? { mentioned } : {}),
		...(keyword ? { keyword } : {}),
	};
	return rule;
}
function authorize(q: Queue, permits: Grant[], target: Static<typeof item>) {
	const d = q.items.find(
		(itemRow) =>
			itemRow.id === target.id && itemRow.session === target.session && itemRow.conversation === target.conversation,
	);
	const grant = permits.find((g) => g.id === d?.grant);
	if (
		d &&
		grant &&
		virtual(grant.room) &&
		!permits.some(
			(p) => p.session === d.session && p.account === grant.account && p.room === d.room && covers(p, grant.room),
		)
	)
		throw forbidden("Room unavailable");
	if (!d || !grant || !q.rules.some((r) => d.rules.includes(r.id) && valid(r, permits)))
		throw forbidden("Matrix delivery unavailable");
	return { d, grant };
}
export function serveSubscriptions(
	host: FacetHost<PiRoamPrincipal>,
	services = { access, grants: trustedGrants },
	github?: GitHubBinding,
) {
	host.serve(Store, (_params, self) => {
		const table = self.table(rows);
		const signals = self.writable(activity());
		const pending = self.query(table, query(rows), 1);
		const permissions = services.grants(self);
		const agents = services.access(self);
		const snapshot = (ctx: Context) => self.tx(async (tx) => (await tx.get(table, row))?.queue ?? empty(), ctx);
		const wake = self.job(wakeJob, {
			run: async ({ request }, ctx) => {
				for (let attempt = 0; ; attempt++) {
					try {
						const q = await snapshot(ctx);
						const permits = await permissions.list(
							ctx,
							q.rules.map((r) => r.session),
						);
						const d = q.items.find(
							(itemRow) =>
								itemRow.request === request &&
								itemRow.status === "pending" &&
								q.rules.some((r) => itemRow.rules.includes(r.id) && r.mode === "wake" && valid(r, permits)),
						);
						if (!d) return {};
						if ((await agents.target(d.session, ctx, ownerOnlyGrant(d.grant))) !== d.conversation)
							throw Error("Subscription paused");
						await agents.wake(d.session, d.conversation, request, ctx, ownerOnlyGrant(d.grant));
						signals.set({ ...signals.value, sent: new Map(signals.value.sent).set(d.session, Date.now()) });
						return {};
					} catch {
						ctx.abortSignal?.throwIfAborted();
						if (attempt === 2) throw Error("Matrix notification unavailable");
						await sleep(1000 * 5 ** attempt, ctx);
					}
				}
			},
			finish: async (outcome, tx) => {
				const record = await tx.get(table, row);
				if (!record) return;
				const queue = structuredClone(record.queue);
				for (const d of queue.items)
					if (d.request === outcome.args.request && d.status === "pending")
						d.status = outcome.kind === "done" ? "notified" : "failed";
				tx.put(table, { ...row, queue });
			},
		});
		function change<T>(ctx: Context, modify: (q: Queue, requests: string[]) => T) {
			return self.tx(async (tx) => {
				const queue = structuredClone((await tx.get(table, row))?.queue ?? empty());
				const requests: string[] = [];
				const result = modify(queue, requests);
				tx.put(table, { ...row, queue });
				for (const request of requests) tx.start(wake, { request }, { key: request });
				return result;
			}, ctx);
		}
		async function sync(ctx: Context) {
			const start = await snapshot(ctx);
			if (!start.rules.length) return;
			const permits = await permissions.list(
				ctx,
				start.rules.map((r) => r.session),
			);
			const active = new Set(start.rules.filter((r) => valid(r, permits)).map((r) => r.id));
			const removed = new Set(start.rules.filter((r) => !active.has(r.id)).map((r) => r.id));
			if (removed.size) await change(ctx, (q) => prune(q, (r) => !removed.has(r.id)));
			const targets = new Map<string, string>();
			for (const r of start.rules)
				if (active.has(r.id) && !targets.has(r.session + ownerOnlyGrant(r.grant)))
					targets.set(
						r.session + ownerOnlyGrant(r.grant),
						await agents.target(r.session, ctx, ownerOnlyGrant(r.grant)),
					);
			const paused = start.rules
				.filter((r) => targets.get(r.session + ownerOnlyGrant(r.grant)) !== r.conversation)
				.map((r) => r.id);
			if (signals.value.failed || signals.value.paused.join() !== paused.join())
				signals.set({ ...signals.value, paused, failed: false });
			await Promise.all(
				start.streams.map(async (stream) => {
					const rules = start.rules.filter(
						(r) =>
							r.account === stream.account &&
							active.has(r.id) &&
							targets.get(r.session + ownerOnlyGrant(r.grant)) === r.conversation,
					);
					if (!rules.length) return;
					const grant = permits.find((g) => g.id === rules[0].grant);
					if (!grant) return;
					const scoped = expand(rules, permits);
					const rooms = [...new Set(scoped.map((r) => r.room))];
					if (!rooms.length) return;
					try {
						const reader = await permissions.reader(grant, rooms, ctx);
						const result = await reader.poll(stream.cursor);
						if (result.next === stream.cursor && !result.events.length && !result.gaps.length && !stream.error)
							return;
						const events: Message[] = [];
						for (const event of result.events) {
							const checked = await verifiedEdit(event, reader.event);
							if (checked) events.push(checked);
						}
						const fresh = await permissions.list(
							ctx,
							rules.map((r) => r.session),
						);
						const enabled = rules.filter((r) => valid(r, fresh));

						const committed = await change(ctx, (q, requests) => {
							const current = q.streams.find((s) => s.account === stream.account);
							if (!current || current.cursor !== stream.cursor) return;
							if (q.rules.some((r) => r.account === stream.account && !active.has(r.id))) return;
							current.cursor = result.next;
							current.error = "";
							current.gaps = [...new Set([...current.gaps, ...result.gaps])];
							current.encrypted = [
								...new Set([...current.encrypted, ...events.filter((e) => e.encrypted).map((e) => e.room)]),
							];
							requests.push(...route(q, expand(enabled, fresh), events));
							return true;
						});
						if (committed && events.length) {
							const now = Date.now();
							signals.set({
								...signals.value,
								received: now,
								bridged: trusted(grant.id) ? now : signals.value.bridged,
							});
						}
					} catch {
						ctx.abortSignal?.throwIfAborted();
						await change(ctx, (q) => {
							const current = q.streams.find((s) => s.account === stream.account);
							if (current) current.error = "Matrix sync interrupted; retrying from checkpoint";
						});
						await sleep(10000, ctx);
					}
				}),
			);
		}
		self.onLive(async (ctx) => {
			for (;;) {
				try {
					await until(pending, (list) => !!list[0]?.queue.rules.length, ctx);
					await sync(ctx);
				} catch {
					signals.set({ ...signals.value, failed: true });
					ctx.abortSignal?.throwIfAborted();
					await sleep(10000, ctx);
				}
				await sleep(1500, ctx);
			}
		});
		const update = async (
			target: Static<typeof item>,
			ctx: Context,
			outcome?: Queue["recent"][number]["outcome"],
		) => {
			const permits = await permissions.list(ctx, [target.session]);
			const result = await change(ctx, (q) => {
				const { d } = authorize(q, permits, target);
				if (outcome) acknowledge(q, d.id, outcome);
				else d.status = "read";
				return null;
			});
			if (outcome)
				signals.set({
					...signals.value,
					reviewed: new Map(signals.value.reviewed).set(target.session, Date.now()),
				});
			return result;
		};
		return {
			ruleInfo: self.derive([pending, signals], ([list, a]) => ruleInfo(list[0]?.queue ?? empty(), a)),
			traffic: self.derive([pending, signals], ([list, a]) => summarize(list[0]?.queue ?? empty(), a)),
			snapshot: (_, ctx) => snapshot(ctx),
			add: ({ rule, cursor }, ctx) =>
				change(ctx, (q) => {
					const existing = q.rules.find((r) => r.id === rule.id);
					if (existing) return existing;
					q.rules.push(rule);
					if (!q.streams.some((s) => s.account === rule.account))
						q.streams.push({ account: rule.account, cursor, gaps: [], encrypted: [], error: "" });
					return rule;
				}),
			remove: ({ session, conversation, id }, ctx) =>
				change(ctx, (q) => {
					prune(q, (r) => r.session !== session || r.conversation !== conversation || r.id !== id);
					return null;
				}),
			opened: (target, ctx) => update(target, ctx),
			ack: (target, ctx) => update(target, ctx, target.outcome),
		};
	});
	contribute(host, matrix.id("sync"), (self) => {
		self.get(Store, {});
	});
	host.serve(
		Subscriptions,
		({ conversation }, principal, _admission, self) => {
			const session = caller(principal);
			const store = self.get(Store, {});
			const permissions = services.grants(self);
			const agents = services.access(self);
			const mine = (r: Rule | Delivery) => r.session === session && r.conversation === conversation;
			async function current(ctx: Ctx<PiRoamPrincipal>, discovery = false) {
				if (conversation && (await agents.target(session, ctx)) === conversation)
					return (await permissions.list(ctx, [session])).filter((g) => g.session === session);
				if (!conversation || (await agents.target(session, ctx, true)) !== conversation)
					throw forbidden("Use the main conversation of a private session");
				const allowed = (await permissions.list(ctx, [session])).filter(
					(g) => g.session === session && ownerOnlyGrant(g.id),
				);
				if (!allowed.length && !(discovery && (await github?.(ctx))?.room))
					throw forbidden("Use the main conversation of a private session");
				return allowed;
			}
			return {
				sources: async (_, ctx) =>
					JSON.stringify(
						(await current(ctx, true)).map(({ id, room, label, allowWake }) => ({
							grant: id,
							room,
							label,
							allowWake,
						})),
					),
				subscribe: async (args, ctx) => {
					const { room, mode = "wake" } = args;
					const permits = await current(ctx);
					const matches = permits.filter((g) => g.room === room && (!args.grant || args.grant === g.id));
					const g = matches[0];
					if (matches.length !== 1 || !g || (!g.allowWake && mode === "wake"))
						throw forbidden("Select one permitted Matrix source and mode");
					const scope = virtual(room) ? permits.filter((p) => covers(p, room)).map((p) => p.room) : [room];
					if (!scope.length && virtual(room)) {
						const sample = permits.find((p) => trusted(p.id) && !virtual(p.room));
						if (sample) scope.push(sample.room);
					}
					if (!scope.length) throw forbidden("No bridged rooms yet");
					const reader = await permissions.reader(g, scope, ctx);
					const rule = subscription(session, conversation, g, args);
					const { next } = await reader.poll();
					if (!valid(rule, await current(ctx))) throw forbidden("Grant changed");
					return JSON.stringify(await store.add({ rule, cursor: next }, ctx));
				},
				subscriptions: async (_, ctx) => {
					const permits = await current(ctx);
					const q = await store.snapshot({}, ctx);
					const subscriptions = q.rules.filter((r) => mine(r) && valid(r, permits));
					const deliveries = q.items
						.filter((d) => mine(d) && subscriptions.some((r) => d.rules.includes(r.id)))
						.map(({ id, room, status }) => ({ id, room, status }));
					const warnings = subscriptions.flatMap((r) => {
						const s = q.streams.find((stream) => stream.account === r.account);
						if (!s) return [];
						return [
							s.error,
							s.gaps.some((id) => id === r.room || permits.some((p) => p.room === id && covers(p, r.room)))
								? "History gap"
								: "",
							s.encrypted.some((id) => id === r.room || permits.some((p) => p.room === id && covers(p, r.room)))
								? "Encrypted content unavailable"
								: "",
						]
							.filter(Boolean)
							.map((text) => `${r.room}: ${text}`);
					});
					return JSON.stringify({ subscriptions, deliveries, warnings: [...new Set(warnings)] });
				},
				unsubscribe: async ({ id }, ctx) => {
					await current(ctx);
					await store.remove({ session, conversation, id }, ctx);
					return JSON.stringify({ removed: id });
				},
				history: async ({ room, thread }, ctx) => {
					const permits = await current(ctx);
					const g = permits.find((p) => p.room === room && trusted(p.id) && !virtual(room));
					if (!g) throw forbidden("Only trusted bridged rooms can be queried");
					const reader = await permissions.reader(g, [room], ctx);
					const result = thread
						? await reader.thread(room, thread)
						: { messages: await reader.read(room), complete: false };
					if (!(await current(ctx)).some((p) => p.id === g.id)) throw forbidden("Access changed");
					return JSON.stringify(result);
				},
				read: async ({ id }, ctx) => {
					const target = { session, conversation, id };
					const permits = await current(ctx);
					const { d, grant } = authorize(await store.snapshot({}, ctx), permits, target);
					const reader = await permissions.reader(grant, [d.room], ctx);
					const message = await verifiedEdit(await reader.event(d.room, d.event), reader.event);
					if (!message) throw forbidden("Cannot verify Matrix edit");
					const context: Message[] = [];
					const unavailable: string[] = [];
					for (const parent of new Set([message.threadRootId, message.replyToId, message.replacesId]))
						if (parent && parent !== message.id) {
							try {
								context.push(await reader.event(d.room, parent));
							} catch {
								unavailable.push(parent);
							}
						}
					authorize(await store.snapshot({}, ctx), await current(ctx), target);
					await store.opened(target, ctx);
					return JSON.stringify({ id, message, context, unavailable });
				},
				ack: async ({ id, outcome }, ctx) => {
					authorize(await store.snapshot({}, ctx), await current(ctx), { session, conversation, id });
					await store.ack({ session, conversation, id, outcome }, ctx);
					return JSON.stringify({ digested: id, outcome });
				},
			};
		},
		{
			admit: (_, p) => constant(p.kind === "worker" ? allow({}) : deny("Session worker only")),
			untraced: true,
			accepts: { 1: {} },
		},
	);
}

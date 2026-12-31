import { posix } from "node:path";
import {
	allow,
	Caller,
	arr,
	evolve,
	nul,
	bool,
	constant,
	contribute,
	type Ctx,
	defineFacet,
	deny,
	eq,
	int,
	invalid,
	json,
	method,
	obj,
	oneOf,
	type PiRoamPrincipal,
	query,
	SessionId,
	sleep,
	type Static,
	str,
	until,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, Location, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import {
	callerOfPrincipal,
	admitOwner,
	givesTo,
	ServerRuntime,
	Things,
	type RemoteTerminal,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	Background,
	BackgroundTools,
	backgroundSwitches,
	ReadArgs,
	Result,
	Start,
	StopArgs,
	Task,
	TaskList,
	TaskOutput,
	TaskPanel,
} from "./contract.ts";
import { keptTerminals, checkWork } from "./machine.ts";
import { completion } from "./completion.ts";
import { changedLog, TaskLog, tail } from "./output.ts";
import { background } from "./plugin.ts";

const switches = background.thingValue(BackgroundTools, "switches", switchesValue(backgroundSwitches));
const EngineV1 = background.local("engine", {
	version: 1,
	params: {},
	members: {
		start: method(obj({ session: SessionId, args: Start }), Result),
		list: method(obj({ session: SessionId }), TaskList),
		read: method(obj({ session: SessionId, args: ReadArgs }), TaskOutput),
		stop: method(obj({ session: SessionId, args: StopArgs }), Result),
	},
});
const Details = obj({
	task: Task,
	callId: str(),
	location: Location,
	conversation: ConversationKey,
	notify: oneOf("always", "never", "failure"),
	deadline: int(),
	output: str(),
	skipped: int(),
});
type Details = Static<typeof Details>;
const Jobs = background.table("jobs", {
	version: 1,
	columns: { id: str(), session: SessionId, active: bool(), details: json(Details, { version: 1 }) },
	key: ["id"],
	indexes: { by_session: ["session", "id"], by_active: ["active"] },
});
type Context = Ctx<PiRoamPrincipal>;
type Running = { terminal: RemoteTerminal; log: TaskLog; exit?: number; lost?: boolean };
const scope = (session: SessionId) => `background-${session}`;
const history = 50;
const maxActive = 8;
const totalActive = 512;

const Archives = background.table("archives", {
	version: 1,
	columns: { session: SessionId, id: str() },
	key: ["session", "id"],
});
const EngineV2 = evolve(EngineV1, (edit) =>
	edit
		.addState("revision", int())
		.addMethod("overview", obj({ session: SessionId }), obj({ tasks: arr(Task), archived: arr(str()) }))
		.addMethod("archive", obj({ session: SessionId, ids: arr(str()), action: oneOf("archive", "restore") }), nul()),
);
const Engine = evolve(EngineV2, (edit) =>
	edit
		.addMethod("panelRead", obj({ session: SessionId, args: ReadArgs, caller: Caller }), TaskOutput)
		.addMethod("panelStop", obj({ session: SessionId, args: StopArgs, caller: Caller }), Result),
);
export default defineFacet((host) => {
	serveToolSwitches(host, BackgroundTools, backgroundSwitches, switches);
	host.serve(
		Background,
		({ session }, _principal, _admitted, self) => {
			const engine = self.get(Engine, {});
			return {
				start: (args, ctx) => engine.start({ session, args }, ctx),
				list: (_, ctx) => engine.list({ session }, ctx),
				read: (args, ctx) => engine.read({ session, args }, ctx),
				stop: (args, ctx) => engine.stop({ session, args }, ctx),
			};
		},
		{
			admit: ({ session }, principal, self) => {
				const denied = deny("Only active agents of this session can manage its background tasks.");
				if (principal.kind !== "worker" || principal.session !== session) return constant(denied);
				const grants = givesTo(self, session, { kind: "agent", session });
				const admitted = allow({});
				return self.derive([grants], ([answer]) => (Object.hasOwn(answer, session) ? admitted : denied));
			},
		},
	);
	host.serve(
		TaskPanel,
		({ session }, principal, _admitted, self) => {
			const engine = self.get(Engine, {});
			const view = self.writable<{ tasks: Task[]; archived: string[] }>({ tasks: [], archived: [] });
			self.onLive(async (ctx) => {
				let revision = -1;
				for (;;) {
					revision = await until(engine.revision, (value) => value !== revision, ctx);
					view.set(await engine.overview({ session }, ctx));
				}
			});
			return {
				tasks: self.derive([view], ([data]) => data.tasks),
				archived: self.derive([view], ([data]) => data.archived),
				readLog: async ({ id, known }, ctx) => {
					const { output } = await engine.panelRead(
						{ session, args: { id }, caller: callerOfPrincipal(principal) },
						ctx,
					);
					return changedLog(output, known);
				},
				read: (args, ctx) => engine.panelRead({ session, args, caller: callerOfPrincipal(principal) }, ctx),
				stop: (args, ctx) => engine.panelStop({ session, args, caller: callerOfPrincipal(principal) }, ctx),
				archive: (args, ctx) => engine.archive({ ...args, session }, ctx),
			};
		},
		{ admit: admitOwner, accepts: { 1: {} } },
	);

	contribute(host, background.id("watch-jobs"), (self) => {
		self.get(Engine, {});
	});
	host.serve(Engine, (_params, self) => {
		const things = self.get(Things, {});
		const keep = self.registry(MachineConnections);
		const runtime = self.registry(ServerRuntime);
		const jobs = self.table(Jobs);
		const archivedTasks = self.table(Archives);
		const revision = self.writable(0);
		const update = () => revision.set(revision.value + 1);
		const active = self.query(
			jobs,
			query(Jobs).where((row) => eq(row.active, true)),
			totalActive,
		);
		const running = new Map<string, Running>();
		const busy = new Set<string>();
		const failures = new Map<string, { next: number; count: number }>();
		const own = (session: SessionId) =>
			query(Jobs)
				.where((row) => eq(row.session, session))
				.orderBy((row) => row.id, "desc");
		const rows = (session: SessionId, ctx: Context) =>
			self.tx(async (tx) => (await tx.page(jobs, own(session), history + maxActive)).items, ctx);
		const get = async (session: SessionId, id: string, ctx: Context) => {
			const row = await self.tx((tx) => tx.get(jobs, { id }), ctx);
			if (!row || row.session !== session) throw invalid("args", "Unknown background task.");
			return row.details;
		};
		const save = (session: SessionId, details: Details, pending: boolean, ctx: Context) =>
			self.tx(async (tx) => {
				tx.put(jobs, { session, id: details.task.id, active: pending, details });
			}, ctx);
		const watch = (id: string, terminal: RemoteTerminal, log: TaskLog) => {
			const entry: Running = { terminal, log };
			running.set(id, entry);
			void terminal.exited.then(
				(code) => {
					entry.exit = code;
				},
				() => {
					entry.lost = true;
				},
			);
		};
		const monitor = async (session: SessionId, id: string, ctx: Context) => {
			const saved = await get(session, id, ctx);
			const { task, location, deadline, notify, conversation } = saved;
			const [state] = await things.archivedOf({ workspaces: [session] }, ctx);
			const archived = !state || state.archived;
			let entry = running.get(id);
			if (entry?.lost) {
				running.delete(id);
				entry = undefined;
			}
			const hostMachine = await reachMachine(things, keep.value, session, location.machine, ctx);
			const terminals = hostMachine?.terminals;
			if (!terminals) throw new Error("The task machine is unavailable.");
			const group = scope(session);
			let status = task.status;
			let code = task.exitCode;
			if (!entry && (status === "running" || status === "stopping")) {
				const kept = (await terminals.list(group)).find((item) => item.tag === id);
				if (!kept) status = status === "stopping" ? "stopped" : "lost";
				else {
					const log = new TaskLog();
					const replay = Promise.withResolvers<void>();
					let received = 0;
					const terminal = await terminals.attach({
						scope: group,
						id: kept.id,
						onData: (bytes, offset) => {
							log.append(bytes, offset);
							received = offset + bytes.length;
							if (received >= kept.end) replay.resolve();
						},
					});
					watch(id, terminal, log);
					entry = running.get(id);
					if (kept.exitCode !== null) code = await terminal.exited;
					else if (received < kept.end) await Promise.race([replay.promise, terminal.exited, sleep(2000, ctx)]);
					if (received < kept.end) {
						terminal.detach();
						running.delete(id);
						throw Error("Terminal replay is incomplete");
					}
				}
			}
			if (status === "running" || status === "stopping") {
				code = entry?.exit ?? code;
				if (code !== null) status = code === 0 ? "succeeded" : "failed";
				else if (status === "stopping" || archived) status = "stopped";
				else if (deadline && Date.now() >= deadline) status = "timed-out";
				else return;
			}
			const details = { ...saved, ...entry?.log.snapshot(), task: { ...task, status, exitCode: code } };
			await save(
				session,
				status === "stopped" ? { ...details, task: { ...details.task, status: "stopping" } } : details,
				true,
				ctx,
			);
			const kept = (await terminals.list(group)).find((item) => item.tag === id);
			if (kept) await terminals.close(group, kept.id);
			running.delete(id);
			if (
				!archived &&
				status !== "stopped" &&
				notify !== "never" &&
				(notify === "always" || status !== "succeeded")
			) {
				await runtime.value.host.root(async (root) => {
					const control = await root.get(SessionControl, { session });
					await control.send(
						{
							conversation,
							...completion(details.task),
							author: { kind: "plugin", plugin: background.name, name: "Background Tasks" },
							whenBusy: "followUp",
						},
						root,
					);
				}, ctx);
			}
			await save(session, details, false, ctx);
			update();
		};
		self.onLive(async (ctx) => {
			try {
				for (;;) {
					const current = await until(active, (items) => items.length > 0, ctx);
					await Promise.all(
						current.map(async ({ session, id }) => {
							if (busy.has(id) || (failures.get(id)?.next ?? 0) > Date.now()) return;
							busy.add(id);
							try {
								await monitor(session, id, ctx);
								failures.delete(id);
							} catch {
								const count = (failures.get(id)?.count ?? 0) + 1;
								if (count === 1) console.error(`[Background Tasks] Could not update ${id}; retrying.`);
								failures.set(id, { count, next: Date.now() + Math.min(60000, 1000 * 2 ** count) });
								ctx.abortSignal?.throwIfAborted();
							} finally {
								busy.delete(id);
							}
						}),
					);
					await sleep(1000, ctx);
				}
			} finally {
				for (const { terminal } of running.values()) terminal.detach();
				running.clear();
			}
		});
		const read = async (session: SessionId, args: Static<typeof ReadArgs>, ctx: Context, caller?: Caller) => {
			const saved = await get(session, args.id, ctx);
			await checkWork(things, session, saved.location.machine, ctx, caller);
			return { ...saved.task, output: tail(running.get(args.id)?.log.snapshot() ?? saved, args.lines) };
		};
		const stop = async (session: SessionId, { id }: Static<typeof StopArgs>, ctx: Context, caller?: Caller) => {
			while (busy.has(id)) await sleep(50, ctx);
			busy.add(id);
			try {
				const saved = await get(session, id, ctx);
				await checkWork(things, session, saved.location.machine, ctx, caller);
				if (saved.task.status === "running" || saved.task.status === "stopping") {
					if (running.get(id)?.exit === undefined)
						await save(session, { ...saved, task: { ...saved.task, status: "stopping" } }, true, ctx);
					await monitor(session, id, ctx);
				}
				return { id, status: (await get(session, id, ctx)).task.status };
			} finally {
				busy.delete(id);
			}
		};
		return {
			revision: self.derive([revision], ([number]) => number),
			overview: ({ session }, ctx) =>
				self.tx(
					async (tx) => ({
						tasks: (await tx.page(jobs, own(session), history + maxActive)).items.map((row) => row.details.task),
						archived: (
							await tx.page(
								archivedTasks,
								query(Archives).where((row) => eq(row.session, session)),
								history + maxActive,
							)
						).items.map((row) => row.id),
					}),
					ctx,
				),
			archive: async ({ session, ids, action }, ctx) => {
				await self.tx(async (tx) => {
					for (const id of new Set(ids)) {
						const job = await tx.get(jobs, { id });
						if (!job || job.session !== session || job.active) continue;
						if (action === "archive") tx.put(archivedTasks, { session, id });
						else tx.delete(archivedTasks, { session, id });
					}
				}, ctx);
				update();
				return null;
			},
			start: async ({ session, args }, ctx) => {
				const { location, command, cwd, callId, timeout } = args;
				if (!command.trim() || command.includes("\0") || cwd?.includes("\0"))
					throw invalid("args", "Invalid command or directory.");
				const terminals = await keptTerminals(things, keep, session, location, ctx);
				const id = uuidv7();
				const startedAt = Date.now();
				const details: Details = {
					task: { id, label: args.label ?? "Bash", status: "running", exitCode: null, startedAt },
					location,
					callId,
					conversation: args.conversation,
					deadline: timeout ? startedAt + timeout * 1000 : 0,
					notify: args.notify ?? "always",
					skipped: 0,
					output: "",
				};
				busy.add(id);
				try {
					const prior = await self.tx(async (tx) => {
						if (
							(
								await tx.page(
									jobs,
									query(Jobs).where((row) => eq(row.active, true)),
									totalActive,
								)
							).items.length >= totalActive
						)
							throw invalid("args", "Too many active background tasks on this Pi.");
						const ownRows = (await tx.page(jobs, own(session), history + maxActive)).items;
						const duplicate = ownRows.find(
							(row) => row.details.callId === callId && row.details.conversation === args.conversation,
						);
						if (duplicate) return duplicate.details.task;
						if (ownRows.filter((row) => row.active).length >= maxActive)
							throw invalid("args", "At most eight active tasks per session.");
						for (const old of ownRows.filter((row) => !row.active).slice(history - 1)) {
							tx.delete(archivedTasks, { session, id: old.id });
							tx.delete(jobs, { id: old.id });
						}
						tx.put(jobs, { session, id, active: true, details });
						return null;
					}, ctx);
					update();
					if (prior) return { id: prior.id, status: prior.status };
					const log = new TaskLog();
					const terminal = await terminals.open({
						cwd: posix.resolve(location.folder, cwd ?? "."),
						argv: ["bash", "-c", command],
						cols: 120,
						rows: 30,
						keep: { scope: scope(session), tag: id },
						onData: (bytes, offset) => log.append(bytes, offset),
					});
					watch(id, terminal, log);
					return { id, status: "running" };
				} finally {
					busy.delete(id);
				}
			},
			list: async ({ session }, ctx) => ({ tasks: (await rows(session, ctx)).map((row) => row.details.task) }),
			read: ({ session, args }, ctx) => read(session, args, ctx),
			stop: ({ session, args }, ctx) => stop(session, args, ctx),
			panelRead: ({ session, args, caller }, ctx) => read(session, args, ctx, caller),
			panelStop: ({ session, args, caller }, ctx) => stop(session, args, ctx, caller),
		};
	});
});

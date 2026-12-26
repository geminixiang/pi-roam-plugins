import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import {
	Caller,
	checkValue,
	contribute,
	type Ctx,
	type FacetHost,
	forbidden,
	invalid,
	int,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { acpPlugin } from "../plugin.ts";
import { AcpSessionKind, RESTING, type Sender } from "./contract.ts";
import { AcpRuns, serveRuns } from "./runs.ts";
import { AcpStore, serveStore } from "./store.ts";

const ArchivedThrough = acpPlugin.thingValue(AcpSessionKind, "archived-through", {
	version: 1,
	schema: int(),
	empty: -1,
});
type CheckDevice = (workspace: WorkspaceId, caller: Caller, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;

export function serveLegacySessions(host: FacetHost<PiRoamPrincipal>, checkDevice: CheckDevice): void {
	serveStore(host);
	serveRuns(host);
	contribute(host, acpPlugin.id("keep-runs"), (self) => {
		self.get(AcpRuns, {});
	});
	thingServer(host, AcpSessionKind, {
		values: [ArchivedThrough],
		implement: ({ thing, workspace, caller, self }) => {
			const archived = ArchivedThrough.at(self, thing);
			const store = self.get(AcpStore, {});
			const runs = self.get(AcpRuns, {});
			const row = self.liveQuery(store.sessions.one, { session: thing }, { first: 1 });
			const recent = self.liveQuery(store.items.ofSession, { session: thing }, { first: 1 });
			const list = () => self.list("items", [[store.items.ofSession, { session: thing }]], { first: 60 });
			let items: ReturnType<typeof list> | undefined;
			const theItems = () => (items ??= list());
			const mayRun = (ctx: Ctx<PiRoamPrincipal>) => checkDevice(workspace, caller, ctx);
			return {
				activity: () =>
					self.derive([runs.live, recent, archived.value], ([all, latest, through]) => {
						const live = all[thing] ?? RESTING;
						const last = latest.rows[0];
						const state =
							live.state === "asking"
								? "asking"
								: live.state !== "resting"
									? "running"
									: live.error || last?.kind === "error"
										? "failed"
										: "succeeded";
						return {
							state,
							at: live.items[0]?.at ?? last?.at ?? 0,
							archived: live.state === "resting" && through >= (last?.seq ?? 0),
						};
					}),
				archiveActivity: async ({ archived: hide }, ctx) => {
					if (hide && (runs.live.value[thing] ?? RESTING).state !== "resting")
						throw invalid("args", "Stop the agent before archiving.");
					const through = hide ? (recent.value.rows[0]?.seq ?? 0) : -1;
					await archived.update(() => through, ctx);
					return null;
				},
				agent: () => self.derive([row], ([{ rows }]) => rows[0]?.agent ?? "claude"),
				folder: () => self.derive([row], ([{ rows }]) => rows[0]?.folder ?? ""),
				items: () => theItems().value,
				more: async (ctx) => {
					await theItems().more(ctx);
					return null;
				},
				live: () => self.derive([runs.live], ([by]) => by[thing] ?? RESTING),
				send: async ({ text }, ctx) => {
					await mayRun(ctx);
					return runs.send({ session: thing, text, from: senderOf(caller, ctx.principal) }, ctx);
				},
				stop: (ctx) => runs.stop({ session: thing }, ctx),
				answer: async (args, ctx) => {
					await mayRun(ctx);
					return runs.answer({ session: thing, ...args }, ctx);
				},
				setOption: async (args, ctx) => {
					await mayRun(ctx);
					return runs.setOption({ session: thing, ...args }, ctx);
				},
				wake: async (ctx) => {
					await mayRun(ctx);
					return runs.wake({ session: thing }, ctx);
				},
			};
		},
		making: async ({ thing, workspace, input, by }, ctx) => {
			if (!isCaller(by)) throw forbidden("acp: only a person, an agent or the server starts a coding agent");
			await checkDevice(workspace, by, ctx);
			const folder = await folderAt(input.folder);
			await (await ctx.get(AcpStore, {})).make({ session: thing, agent: input.agent, folder }, ctx);
		},
		made: async ({ thing, input, by }, ctx) => {
			if (input.message === undefined || input.message.trim() === "") return;
			const store = await ctx.get(AcpStore, {});
			if ((await store.read({ session: thing }, ctx)).nextSeq > 0) return;
			await (
				await ctx.get(AcpRuns, {})
			).send({ session: thing, text: input.message, ...(isCaller(by) ? { from: { by, name: "Pi" } } : {}) }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(AcpRuns, {})).close({ session: thing }, ctx);
			await (await ctx.get(AcpStore, {})).clear({ session: thing }, ctx);
		},
	});
}

function senderOf(by: Caller, principal: PiRoamPrincipal | undefined): Sender {
	return { by, name: principal?.kind === "person" ? principal.name : "Pi" };
}

const isCaller = (by: unknown): by is Caller => checkValue(Caller, by) === undefined;

async function folderAt(typed: string): Promise<string> {
	const whole = typed === "~" || typed.startsWith("~/") ? path.join(homedir(), typed.slice(1)) : typed;
	if (!path.isAbsolute(whole)) throw invalid("args", `The folder must be a full path: ${typed}`);
	try {
		const real = await realpath(whole);
		if ((await stat(real)).isDirectory()) return real;
	} catch {
		throw invalid("args", `There is no folder ${typed} on this device.`);
	}
	throw invalid("args", `There is no folder ${typed} on this device.`);
}

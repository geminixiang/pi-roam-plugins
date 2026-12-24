// A coding agent's session on the server. The things layer admits; what runs programs also asks for This device (Use of
// a person, Work of an agent), as Pi Roam's own terminals do. Stopping asks for nothing more.
import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import {
	Caller,
	checkValue,
	contribute,
	type Ctx,
	defineFacet,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { serveAgents } from "./agent-server.ts";
import { AcpSessionKind, RESTING, type Sender } from "./contract.ts";
import { acpPlugin } from "./plugin.ts";
import { AcpRuns, serveRuns } from "./runs.ts";
import { AcpStore, serveStore } from "./store.ts";

export default defineFacet((host, facet) => {
	serveAgents(host, facet, checkDevice);
	serveStore(host);
	serveRuns(host);
	// Held for the server's life: see `runs.ts`.
	contribute(host, acpPlugin.id("keep-runs"), (self) => {
		self.get(AcpRuns, {});
	});
	thingServer(host, AcpSessionKind, {
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(AcpStore, {});
			const runs = self.get(AcpRuns, {});
			const row = self.liveQuery(store.sessions.one, { session: thing }, { first: 1 });
			const list = () => self.list("items", [[store.items.ofSession, { session: thing }]], { first: 60 });
			let items: ReturnType<typeof list> | undefined;
			const theItems = () => (items ??= list());
			const mayRun = (ctx: Ctx<PiRoamPrincipal>) => checkDevice(workspace, caller, ctx);
			return {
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
			// A plugin's or a thing's own make names nobody whose access to this device could be checked.
			if (!isCaller(by)) throw forbidden("acp: only a person, an agent or the server starts a coding agent");
			await checkDevice(workspace, by, ctx);
			const folder = await folderAt(input.folder);
			await (await ctx.get(AcpStore, {})).make({ session: thing, agent: input.agent, folder }, ctx);
		},
		made: async ({ thing, input, by }, ctx) => {
			if (input.message === undefined || input.message.trim() === "") return;
			const store = await ctx.get(AcpStore, {});
			// Run again after a failure: the first message goes once.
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
});

/** Who sends: a person by the name they are signed in with, a session's agent as Pi. */
function senderOf(by: Caller, principal: PiRoamPrincipal | undefined): Sender {
	return { by, name: principal?.kind === "person" ? principal.name : "Pi" };
}

const isCaller = (by: unknown): by is Caller => checkValue(Caller, by) === undefined;

/** Refuses a caller who may not run programs on This device at `workspace`. */
async function checkDevice(workspace: WorkspaceId, caller: Caller, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") throw invalid("args", "acp: This device is not there");
	checkMachine(device, caller, await machineAnswer(await ctx.get(Things, {}), workspace, device, caller, ctx));
}

/** The folder as the disk spells it, links followed; refused when it is none. */
async function folderAt(typed: string): Promise<string> {
	const whole = typed === "~" || typed.startsWith("~/") ? path.join(homedir(), typed.slice(1)) : typed;
	if (!path.isAbsolute(whole)) throw invalid("args", `The folder must be a full path: ${typed}`);
	try {
		const real = await realpath(whole);
		if ((await stat(real)).isDirectory()) return real;
	} catch {
		// Not there, or not readable: said below.
	}
	throw invalid("args", `There is no folder ${typed} on this device.`);
}

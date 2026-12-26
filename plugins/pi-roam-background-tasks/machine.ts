import {
	type Caller,
	callerKeyOf,
	type Context,
	type Ctx,
	forbidden,
	type Reference,
	type RegistryValue,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { SessionAccess, type Things } from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	type KeptTerminals,
	machineAnswer,
	type MachineKeep,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";

export async function checkWork(
	things: Reference<typeof Things>,
	session: SessionId,
	machine: MachineId,
	ctx: Context,
): Promise<void> {
	const caller: Caller = { kind: "agent", session };
	checkMachine(machine, caller, await machineAnswer(things, session, machine, caller, ctx));
}

async function checkLocation(session: SessionId, location: Location, ctx: Ctx): Promise<void> {
	const callerKey = callerKeyOf({ kind: "agent", session });
	const access = await ctx.get(SessionAccess, { session, callerKey });
	try {
		const answer = await until(access.answer, (value) => value !== undefined, ctx);
		if (!answer) throw forbidden("No access to the session's agents.");
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: answer.agentThing });
		try {
			const matches = (at: Location | null) => at?.machine === location.machine && at.folder === location.folder;
			if (matches(await until(agent.location, (value) => value !== undefined, ctx))) return;
			const { rows } = await until(agent.conversations, (value) => value !== undefined, ctx);
			if (!rows.some((row) => matches(row.location))) {
				throw forbidden("The session no longer works at this location.");
			}
		} finally {
			agent.release();
		}
	} finally {
		access.release();
	}
}

export async function keptTerminals(
	things: Reference<typeof Things>,
	keep: RegistryValue<MachineKeep>,
	session: SessionId,
	location: Location,
	ctx: Ctx,
): Promise<KeptTerminals> {
	await checkLocation(session, location, ctx);
	await checkWork(things, session, location.machine, ctx);
	const host = await reachMachine(things, keep.value, session, location.machine, ctx);
	if (!host) throw new Error("The session's machine is unavailable.");
	if (host.platform !== "posix") throw new Error("Background Bash tasks do not support Windows machines.");
	if (!host.terminals) throw new Error("The session's machine does not support kept terminals.");
	return host.terminals;
}

import { customDefinition } from "./custom-server.ts";
import { CustomPermissionRequest } from "./custom-permission.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
	Caller,
	checkValue,
	constant,
	type Ctx,
	epochNow,
	type FacetHost,
	type FacetSelf,
	invalid,
	type JsonValue,
	method,
	obj,
	type PiRoamPrincipal,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelsRefreshedAt } from "@earendil-works/pi-roam/v1/providers";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	MachineConnections,
	checkMachine,
	machineAnswer,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import {
	OneThing,
	Things,
	openProcess,
	type RemoteExecutionEnv,
	serveRequestTypes,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { modelDefinition, ModelDefinitions } from "@earendil-works/pi-roam/v1/server/providers";
import {
	ALLOW_ALL,
	DEFAULT_MODE,
	AgentSetup,
	CodingAgentId,
	CodingAgentKind,
	LAUNCH,
	NEVER_ASK,
	PermissionRequest,
	providerTypeOf,
} from "./contract.ts";
import { modelsOf } from "./effort.ts";
import { AgentModels, AgentStore, serveAgentStore } from "./store.ts";
import { AGENT_TITLES } from "../acp/agents.ts";
import { AgentChat, optionOf } from "../acp/chat-client.ts";
import { AgentName } from "../acp/types.ts";
import { acpPlugin } from "../plugin.ts";
import { pipeTo } from "../acp/process-pipe.ts";
import { localEnvironment } from "../acp/programs.ts";
import { commandOf, machinePipe } from "../acp/machine.ts";

const AgentCatalog = acpPlugin.local("agent-catalog", {
	version: 1,
	params: {},
	members: { probe: method(obj({ workspace: WorkspaceId, caller: Caller, agent: AgentName }), AgentSetup) },
});

export function modeOf({ agent, mode, modes }: Pick<AgentSetup, "agent" | "mode" | "modes">): string {
	return !NEVER_ASK.includes(mode) && modes.some(({ value }) => value === mode) ? mode : DEFAULT_MODE[agent];
}

async function checkedMachine(workspace: WorkspaceId, caller: Caller, ctx: Ctx<PiRoamPrincipal>) {
	const { location } = await nearestDefaults(workspace, ctx);
	const machine =
		location === null
			? (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value
			: location.kind === "folder"
				? location.location.machine
				: location.machine;
	if (machine === "") throw invalid("args", "Choose a machine for the agent.");
	checkMachine(machine, caller, await machineAnswer(await ctx.get(Things, {}), workspace, machine, caller, ctx));
	return machine;
}

export function serveAgents(host: FacetHost<PiRoamPrincipal>, self: FacetSelf): void {
	serveAgentStore(host);
	host.serve(AgentCatalog, (_params, object) => {
		const machines = object.registry(MachineConnections);
		const things = object.get(Things, {});
		const device = object.get(OneThing, { kind: ThisDevice.name });
		return {
			probe: async ({ workspace, caller, agent }, ctx) => {
				const machine = await checkedMachine(workspace, caller, ctx);
				if (machine === device.thing.value) {
					const folder = await mkdtemp(path.join(tmpdir(), "acp-ask-"));
					try {
						const [file, ...args] = commandOf(agent);
						return await ask(
							agent,
							new AgentChat({
								folder,
								open: async () =>
									pipeTo(file, args, {
										cwd: folder,
										env: localEnvironment(process.env.PATH ?? ""),
									}),
							}),
							ALLOW_ALL,
						);
					} finally {
						await rm(folder, { recursive: true, force: true });
					}
				}
				const target = await reachMachine(things, machines.value, workspace, machine, ctx);
				const connection = (target?.env as Partial<RemoteExecutionEnv> | undefined)?.connection;
				if (!target || !connection || target.platform !== "posix")
					throw invalid("args", "This machine cannot launch an ACP agent.");
				const folder = target.home;
				return ask(
					agent,
					new AgentChat({
						agent,
						folder,
						open: () => machinePipe(agent, (opts) => openProcess(connection, { ...opts, cwd: folder })),
					}),
				);
			},
		};
	});
	serveRequestTypes(self, [PermissionRequest, CustomPermissionRequest]);
	thingServer(host, CodingAgentKind, {
		implement: ({ thing, workspace, caller, self: object }) => {
			const store = object.get(AgentStore, {});
			const catalog = object.get(AgentCatalog, {});
			const device = object.get(OneThing, { kind: ThisDevice.name });
			const row = object.liveQuery(store.rows.one, { thing }, { first: 1 });
			const of = <T extends JsonValue>(read: (setup: AgentSetup | undefined) => T) =>
				object.derive([row], ([{ rows }]) => read(rows[0]?.setup));
			return {
				agent: of((setup) => setup?.agent ?? "claude"),
				modes: of((setup) => [
					{ value: ALLOW_ALL, name: "Allow everything on This device" },
					...(setup?.modes ?? []).filter(({ value }) => !NEVER_ASK.includes(value)),
				]),
				mode: of((setup) => setup?.mode ?? ""),
				info: of((setup) => ({
					providerType: providerTypeOf(setup?.agent ?? "claude"),
					providerName: AGENT_TITLES[setup?.agent ?? "claude"],
					method: "oauth" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				})),
				models: object.list("models", object.get(AgentModels, { thing }).rows).value,
				modelsRefreshedAt: of<ModelsRefreshedAt>((setup) =>
					setup === undefined ? { kind: "never" } : { kind: "refreshed", at: setup.askedAt },
				),

				promptCache: constant({ retention: "short" as const, warm: false }),
				setPromptCache: async () => {
					throw invalid("args", "A coding agent keeps its own prompt cache.");
				},
				signInAgain: async () => {
					throw invalid("args", "Sign in to the agent in a terminal on the selected machine.");
				},
				authorize: async (_args, ctx) => {
					const { setup } = await store.read({ thing }, ctx);
					if (setup === undefined) throw invalid("args", "This coding agent is gone.");
					const launch = {
						thing,
						device: device.thing.value,
						agent: setup.agent,
						mode: setup.mode === ALLOW_ALL ? ALLOW_ALL : modeOf(setup),
					};
					return { auth: { apiKey: "none" }, env: { [LAUNCH]: JSON.stringify(launch) } };
				},
				refreshModels: async (_args, ctx) => {
					const { setup } = await store.read({ thing }, ctx);
					if (setup === undefined) return null;
					const fresh = await said(catalog.probe({ workspace, caller, agent: setup.agent }, ctx));
					const sizes = new Map(setup.models.map(({ value, size }) => [value, size]));
					const models = fresh.models.map((model) => {
						const size = sizes.get(model.value);
						return size === undefined ? model : { ...model, size };
					});
					const mode = setup.mode === ALLOW_ALL ? ALLOW_ALL : modeOf({ ...fresh, mode: setup.mode });
					await store.put({ thing, setup: { ...fresh, models, mode } }, ctx);
					return null;
				},
				setMode: async ({ mode }, ctx) => {
					if (mode === ALLOW_ALL) {
						const local = device.thing.value;
						if (!local) throw invalid("args", "This device is unavailable.");
						checkMachine(
							local,
							caller,
							await machineAnswer(await ctx.get(Things, {}), workspace, local, caller, ctx),
						);
					} else await checkedMachine(workspace, caller, ctx);
					const { setup } = await store.read({ thing }, ctx);
					if (
						setup === undefined ||
						(mode !== ALLOW_ALL && (NEVER_ASK.includes(mode) || !setup.modes.some(({ value }) => value === mode)))
					)
						throw invalid("args", `The agent has no mode ${mode}.`);
					return store.change({ thing, mode }, ctx);
				},
				learned: async ({ model, size }, ctx) => {
					if (!Number.isSafeInteger(size) || size < 1)
						throw invalid("args", "A model's size is a whole number above 0.");
					return store.change({ thing, size: { model, size } }, ctx);
				},
			};
		},
		making: async ({ thing, workspace, input, by }, ctx) => {
			if (checkValue(Caller, by) !== undefined) throw invalid("args", "Only a person adds a coding agent.");

			const setup = await said(
				(await ctx.get(AgentCatalog, {})).probe({ workspace, caller: by as Caller, agent: input.agent }, ctx),
			);
			await (await ctx.get(AgentStore, {})).put({ thing, setup }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(AgentStore, {})).remove({ thing }, ctx);
		},
	});
	self.contribute(ModelDefinitions, [
		customDefinition,
		{
			kind: CodingAgentKind.name,
			definition: async (provider, model, ctx) => {
				if (checkValue(CodingAgentId, provider) !== undefined) return undefined;

				const thing = provider as unknown as CodingAgentId;
				const { setup } = await (await ctx.get(AgentStore, {})).read({ thing }, ctx);
				const definition = setup && modelsOf(setup).find(({ id }) => id === model);
				return definition === undefined ? undefined : modelDefinition(definition);
			},
		},
	]);
}

async function ask(agent: AgentName, chat: AgentChat, mode = DEFAULT_MODE[agent]): Promise<AgentSetup> {
	try {
		await chat.start();
		const choices = (wanted: "model" | "effort" | "mode") => optionOf(chat.options, wanted)?.choices ?? [];
		const models = choices("model").map(({ value, name }) => ({ value, name }));
		const modes = choices("mode");
		if (mode !== ALLOW_ALL && !modes.some(({ value }) => value === mode))
			throw new Error(
				`${AGENT_TITLES[agent]} does not offer the required permission mode '${DEFAULT_MODE[agent]}'.`,
			);
		return {
			agent,

			models: models.length > 0 ? models : [{ value: "default", name: AGENT_TITLES[agent] }],
			efforts: [...choices("effort")],
			modes: [...modes],
			mode,
			askedAt: epochNow(),
		};
	} finally {
		chat.close();
	}
}

async function said<T>(work: Promise<T>): Promise<T> {
	try {
		return await work;
	} catch (error) {
		throw invalid("args", error instanceof Error ? error.message : String(error));
	}
}

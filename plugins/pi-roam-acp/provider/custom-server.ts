import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
	type Caller,
	constant,
	type Ctx,
	epochNow,
	type FacetHost,
	method,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type PersonId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelsRefreshedAt } from "@earendil-works/pi-roam/v1/providers";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { admitOwner, OneThing, ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { modelDefinition, type ModelDefinitionSource } from "@earendil-works/pi-roam/v1/server/providers";
import { AgentDirectory, combine } from "./directory.ts";
import { directory, installedAgents, prepare } from "../acp/registry.ts";
import { acpPlugin } from "../plugin.ts";
import { AgentChat, optionOf } from "../acp/chat-client.ts";
import { customCommand } from "../acp/machine.ts";
import { pipeTo } from "../acp/process-pipe.ts";
import { localEnvironment } from "../acp/programs.ts";
import { ALLOW_ALL, LAUNCH, NEVER_ASK, providerTypeOf } from "./contract.ts";
import { type CustomAgentId, CustomAgentKind, type CustomLaunch, Program, programIssue } from "./custom.ts";
import { type Catalog, CustomModels, customModelsOf, CustomSetup, serveCustomModels } from "./custom-store.ts";

type Context = Ctx<PiRoamPrincipal>;
async function requireOwner(by: { readonly kind: string; readonly person?: PersonId }, ctx: Context) {
	if (by.kind !== "person" || !by.person || by.person !== (await (await ctx.get(Things, {})).owner({}, ctx)))
		throw forbidden("Only the Pi owner may configure a custom coding agent.");
	return { kind: "person", person: by.person } as const;
}
async function local(workspace: WorkspaceId, caller: Caller, ctx: Context) {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (!device) throw invalid("args", "This device is unavailable.");
	checkMachine(device, caller, await machineAnswer(await ctx.get(Things, {}), workspace, device, caller, ctx));
	return device;
}

export function validateProgram(program: Program) {
	switch (programIssue(program)) {
		case "command":
			throw invalid(
				"args",
				"Enter a name and an executable name or absolute path. Put arguments in separate fields.",
			);
		case "line":
			throw invalid("args", "Each field must be a single line without null characters.");
		case "secret":
			throw invalid(
				"args",
				"Do not put credentials or environment variables in a command. Sign in separately on This device.",
			);
	}
}

async function discover(program: Program): Promise<Catalog> {
	const folder = await mkdtemp(path.join(tmpdir(), "acp-custom-"));
	const options = {
		custom: true,
		folder,
		open: async () => {
			const [file, ...args] = customCommand(program, folder);
			return pipeTo(file, args, { cwd: folder, env: localEnvironment(process.env.PATH ?? "") });
		},
	};
	const chat = new AgentChat(options);
	let timer: NodeJS.Timeout | undefined;
	try {
		await Promise.race([
			chat.start(),
			new Promise<never>((_, reject) => {
				timer = setTimeout(
					() => reject(new Error("The ACP agent did not complete discovery in 30 seconds.")),
					30000,
				);
			}),
		]);
		const choices = (key: "model" | "mode" | "effort") => [...(optionOf(chat.options, key)?.choices ?? [])];
		const models = choices("model");
		if (models.some((model) => !model.value) || new Set(models.map((m) => m.value)).size !== models.length)
			throw new Error("The ACP agent returned empty or duplicate model IDs.");
		return {
			models: models.length ? models : [{ value: "default", name: program.label }],
			efforts: choices("effort"),
			images: chat.images,
			modes: choices("mode").filter(({ value }) => value !== "" && !NEVER_ASK.includes(value)),
			askedAt: epochNow(),
		};
	} catch (error) {
		throw invalid("args", error instanceof Error ? error.message : String(error));
	} finally {
		clearTimeout(timer);
		chat.close();
		await rm(folder, { recursive: true, force: true });
	}
}

function modes(catalog: Catalog | undefined) {
	return [
		{ value: ALLOW_ALL, name: "Allow everything on This device" },
		{ value: "", name: "Agent default" },
		...(catalog?.modes ?? []),
	];
}

const Installer = acpPlugin.local("installer", {
	version: 1,
	params: {},
	members: { resolve: method(Program, Program) },
});
export function serveCustom(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		AgentDirectory,
		(_params, _principal, _grant, object) => {
			const runtime = object.registry(ServerRuntime);
			const browse = () => directory(runtime.value.dataDir);
			return {
				installed: () => installedAgents(),
				browse,
				list: async () => {
					const [installed, available] = await Promise.all([installedAgents(), browse()]);
					return combine(installed, available).entries.map(({ key: _key, ...entry }) => entry);
				},
			};
		},
		{ admit: admitOwner, accepts: { 1: {} } },
	);
	host.serve(Installer, (_params, object) => {
		const runtime = object.registry(ServerRuntime);
		return {
			resolve: async (input) =>
				prepare(input, runtime.value.dataDir).catch((error) => {
					throw invalid("args", error instanceof Error ? error.message : String(error));
				}),
		};
	});
	serveCustomModels(host);
	thingServer(host, CustomAgentKind, {
		values: [CustomSetup],
		making: async ({ by, thing, workspace, input }, ctx) => {
			await local(workspace, await requireOwner(by, ctx), ctx);
			const registry = input.command.startsWith("registry:");
			if (!registry) validateProgram(input);
			const program = registry ? await (await ctx.get(Installer, {})).resolve(input, ctx) : input;
			const catalog = await discover(program);
			await CustomSetup.start(thing, { setup: { program, catalog, mode: ALLOW_ALL } }, ctx);
		},
		implement: ({ thing, caller, workspace, self: object }) => {
			const store = CustomSetup.at(object, thing);
			const required = () => {
				const { setup } = store.value.value;
				if (!setup) throw invalid("args", "This custom coding agent is gone.");
				return setup;
			};
			const configure = async (ctx: Context) => {
				await local(workspace, await requireOwner(caller, ctx), ctx);
			};
			return {
				label: object.derive([store.value], ([{ setup }]) => setup?.program.label ?? ""),
				mode: object.derive([store.value], ([{ setup }]) => setup?.mode ?? ""),
				modes: object.derive([store.value], ([{ setup }]) => modes(setup?.catalog)),
				info: object.derive([store.value], ([{ setup }]) => ({
					providerType: providerTypeOf(`custom-${thing}`),
					providerName: setup?.program.label ?? "Custom ACP",
					method: "oauth" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				})),
				models: object.list("models", object.get(CustomModels, { thing }).rows).value,
				modelsRefreshedAt: object.derive([store.value], ([{ setup }]): ModelsRefreshedAt =>
					setup ? { kind: "refreshed" as const, at: setup.catalog.askedAt } : { kind: "never" as const },
				),
				promptCache: constant({ retention: "short" as const, warm: false }),
				setPromptCache: async () => {
					throw invalid("args", "A coding agent keeps its own prompt cache.");
				},
				signInAgain: async () => {
					throw invalid("args", "Sign in to the agent in a terminal on This device.");
				},
				authorize: async (_args, ctx) => {
					if (caller.kind !== "agent") throw forbidden("Only a session agent may use a custom provider.");
					const device = await local(caller.session, caller, ctx);
					const { program, mode } = required();
					const launch: CustomLaunch = { thing, device, agent: "custom", program, mode };
					return { auth: { apiKey: "none" }, env: { [LAUNCH]: JSON.stringify(launch) } };
				},
				refreshModels: async (_args, ctx) => {
					await configure(ctx);
					const fresh = await discover(required().program);
					return store.update((current) => {
						const { setup } = current;
						if (!setup) return current;
						const sizes = new Map(setup.catalog.models.map(({ value, size }) => [value, size]));
						const models = fresh.models.map((model) => {
							const size = sizes.get(model.value);
							return size === undefined ? model : { ...model, size };
						});
						if (!modes(fresh).some(({ value }) => value === setup.mode))
							throw invalid(
								"args",
								"The configured mode is no longer available. Choose a different mode first.",
							);
						return { setup: { ...setup, catalog: { ...fresh, models } } };
					}, ctx);
				},
				setMode: async ({ mode }, ctx) => {
					await configure(ctx);
					return store.update((current) => {
						if (!current.setup || !modes(current.setup.catalog).some(({ value }) => value === mode))
							throw invalid("args", "The agent does not offer that permission mode.");
						current.setup.mode = mode;
						return current;
					}, ctx);
				},
				learned: async ({ model, size }, ctx) => {
					if (!Number.isSafeInteger(size) || size < 1)
						throw invalid("args", "A model's size is a whole number above 0.");
					return store.update((current) => {
						const found = current.setup?.catalog.models.find((one) => one.value === model);
						if (found) found.size = size;
						return current;
					}, ctx);
				},
			};
		},
	});
}
export const customDefinition: ModelDefinitionSource = {
	kind: CustomAgentKind.name,
	definition: async (provider, model, ctx) => {
		const thing = provider as unknown as CustomAgentId;
		const { current } = (await ctx.get(CustomModels, { thing })).catalog.value;
		const definition = current && customModelsOf(thing, current).find(({ id }) => id === model);
		return definition === undefined ? undefined : modelDefinition(definition);
	},
};

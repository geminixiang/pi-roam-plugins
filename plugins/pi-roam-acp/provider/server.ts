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
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelsRefreshedAt } from "@earendil-works/pi-roam/v1/providers";
import { serveRequestTypes, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions } from "@earendil-works/pi-roam/v1/server/providers";
import {
	ACP_API,
	type AgentSetup,
	ALLOW_ALL,
	CodingAgentId,
	CodingAgentKind,
	LAUNCH,
	NEVER_ASK,
	PermissionRequest,
	providerTypeOf,
} from "./contract.ts";
import { AgentModels, AgentStore, infosOf, serveAgentStore } from "./store.ts";
import { AGENT_TITLES } from "../acp/agents.ts";
import { AgentChat, optionOf } from "../acp/chat-client.ts";
import { AgentName } from "../acp/types.ts";
import { acpPlugin } from "../plugin.ts";
import { pipeTo } from "../acp/process-pipe.ts";
import { programOf } from "../acp/programs.ts";

const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

const AgentAsking = acpPlugin.local("agent-asking", {
	version: 1,
	params: {},
	members: { add: method(obj({ thing: CodingAgentId, agent: AgentName })) },
});

export function serveAgents(
	host: FacetHost<PiRoamPrincipal>,
	self: FacetSelf,
	checkDevice: (workspace: WorkspaceId, caller: Caller, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
): void {
	serveAgentStore(host);
	host.serve(AgentAsking, (_params, object) => {
		const store = object.get(AgentStore, {});
		const runtime = object.registry(ServerRuntime);
		return {
			add: async ({ thing, agent }, ctx) => {
				await store.put(
					{ thing, setup: { ...(await said(ask(agent, runtime.value.dataDir))), mode: ALLOW_ALL } },
					ctx,
				);
				return null;
			},
		};
	});
	serveRequestTypes(self, [PermissionRequest]);
	thingServer(host, CodingAgentKind, {
		implement: ({ thing, workspace, caller, self: object }) => {
			const store = object.get(AgentStore, {});
			const runtime = object.registry(ServerRuntime);
			const row = object.liveQuery(store.rows.one, { thing }, { first: 1 });
			const of = <T extends JsonValue>(read: (setup: AgentSetup | undefined) => T) =>
				object.derive([row], ([{ rows }]) => read(rows[0]?.setup));
			return {
				agent: of((setup) => setup?.agent ?? "claude"),
				modes: of((setup) => [
					{ value: ALLOW_ALL, name: "Allow everything" },
					...(setup?.modes ?? []).filter(({ value }) => value === setup?.mode || !NEVER_ASK.includes(value)),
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
					throw invalid("args", "Sign in to the agent in a terminal on this device.");
				},
				authorize: async (_args, ctx) => {
					const { setup } = await store.read({ thing }, ctx);
					if (setup === undefined) throw invalid("args", "This coding agent is gone.");
					const { file, args, env } = await said(programOf(setup.agent, runtime.value.dataDir));
					const launch = { thing, argv: [file, ...args], env: JSON.stringify(env), mode: setup.mode };
					return { auth: { apiKey: "none" }, env: { [LAUNCH]: JSON.stringify(launch) } };
				},
				refreshModels: async (_args, ctx) => {
					await checkDevice(workspace, caller, ctx);
					const { setup } = await store.read({ thing }, ctx);
					if (setup === undefined) return null;
					const fresh = await said(ask(setup.agent, runtime.value.dataDir));
					const sizes = new Map(setup.models.map(({ value, size }) => [value, size]));
					const models = fresh.models.map((model) => {
						const size = sizes.get(model.value);
						return size === undefined ? model : { ...model, size };
					});
					const there = setup.mode === ALLOW_ALL || fresh.modes.some(({ value }) => value === setup.mode);

					const mode = there ? setup.mode : fresh.mode;
					await store.put({ thing, setup: { ...fresh, models, mode } }, ctx);
					return null;
				},
				setMode: async ({ mode }, ctx) => {
					await checkDevice(workspace, caller, ctx);
					const { setup } = await store.read({ thing }, ctx);
					if (setup === undefined || (mode !== ALLOW_ALL && !setup.modes.some(({ value }) => value === mode)))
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

			await checkDevice(workspace, by as Caller, ctx);
			await said((await ctx.get(AgentAsking, {})).add({ thing, agent: input.agent }, ctx));
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(AgentStore, {})).remove({ thing }, ctx);
		},
	});
	self.contribute(ModelDefinitions, [
		{
			kind: CodingAgentKind.name,
			definition: async (provider, model, ctx) => {
				if (checkValue(CodingAgentId, provider) !== undefined) return undefined;

				const thing = provider as unknown as CodingAgentId;
				const { setup } = await (await ctx.get(AgentStore, {})).read({ thing }, ctx);
				const info = setup && infosOf(setup).find((one) => one.model === model);
				if (setup === undefined || info === undefined) return undefined;
				const { model: id, ...rest } = info;
				return {
					...rest,
					id,
					api: ACP_API,
					provider: providerTypeOf(setup.agent),
					baseUrl: "http://localhost",
					input: ["text", "image"],
					maxTokens: 64_000,

					thinkingLevelMap: Object.fromEntries(
						LEVELS.map((level) => [level, setup.efforts.find(({ value }) => value === level)?.value ?? null]),
					),
				};
			},
		},
	]);
}

const ASK_TIMEOUT_MS = 30_000;

async function ask(agent: AgentName, dataDir: string): Promise<AgentSetup> {
	const { file, args, env } = await programOf(agent, dataDir);
	const folder = await mkdtemp(path.join(tmpdir(), "acp-ask-"));
	const chat = new AgentChat({ folder, open: async () => pipeTo(file, args, { cwd: folder, env }) });
	let timer: NodeJS.Timeout | undefined;
	try {
		const timeout = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error(`${AGENT_TITLES[agent]} did not respond in time.`)), ASK_TIMEOUT_MS);
		});
		await Promise.race([chat.start(), timeout]);
		const choices = (wanted: "model" | "effort" | "mode") => optionOf(chat.options, wanted)?.choices ?? [];
		const models = choices("model").map(({ value, name }) => ({ value, name }));
		return {
			agent,

			models: models.length > 0 ? models : [{ value: "default", name: AGENT_TITLES[agent] }],
			efforts: [...choices("effort")],
			modes: [...choices("mode")],
			mode: optionOf(chat.options, "mode")?.value ?? "",
			askedAt: epochNow(),
		};
	} finally {
		clearTimeout(timer);
		chat.close();
		await rm(folder, { recursive: true, force: true });
	}
}

async function said<T>(work: Promise<T>): Promise<T> {
	try {
		return await work;
	} catch (error) {
		throw invalid("args", error instanceof Error ? error.message : String(error));
	}
}

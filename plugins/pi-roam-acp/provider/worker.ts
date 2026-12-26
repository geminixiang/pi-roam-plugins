import { createHash } from "node:crypto";
import {
	contribute,
	type Context,
	uuidv7,
	type FacetHost,
	type FacetSelf,
	type PiRoamPrincipal,
	type RequestId,
	type Static,
	str,
	untilAborted,
	checkValue,
	obj,
	type Provider,
	BACKGROUND_CONTEXT,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, type ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	GenerationTask,
	hook,
	type Message,
	raiseAsAgents,
	RequestSettled,
	WorkerBusy,
	WorkerRuntime,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";
import { MachineProcesses, type MachineProcessStarter } from "@earendil-works/pi-roam/v1/worker/environments";
import {
	againWhen,
	defineTool,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { remoteMode, CodingAgentKind, LAUNCH, Launch, PermissionRequest, STEP_TOOL, StepArgs } from "./contract.ts";
import { startOf } from "../acp/long-text.ts";
import { AGENT_TITLES } from "../acp/agents.ts";
import { machinePipe } from "../acp/machine.ts";
import { AgentChat, type Step } from "../acp/chat-client.ts";
import type { AgentName } from "../acp/types.ts";
import { respond } from "./stream-response.ts";

import { previous, receiptOf, restore, scopeOf, type Receipt } from "./continuity.ts";
const MARK = `\u0001geminixiang.acp:${uuidv7()}:`;

const IDLE_MS = 10 * 60_000;
const OUTPUT_MAX = 50_000;

type Desk = {
	activity?: () => void;
	context: Context;
	requests: Map<string, { conversation: ConversationKey; receipt: Receipt | undefined }>;
	harness: () => OpenHarness | undefined;
	starter: () => MachineProcessStarter | undefined;
};

type Kept = { readonly scope: string; readonly chat: AgentChat; idle: NodeJS.Timeout | undefined };

export function serveAgentsHere(host: FacetHost<PiRoamPrincipal>, self: FacetSelf): void {
	const desk: Desk = {
		context: BACKGROUND_CONTEXT,
		requests: new Map(),
		harness: () => undefined,
		starter: () => undefined,
	};
	const chats = new Map<string, Kept>();
	const steps = new Map<string, Step>();
	const learn = new Map<string, (model: string, size: number) => void>();
	const agents = new Map<string, AgentName>();
	const told = new Set<string>();

	contribute(host, "geminixiang.acp.desk", (part) => {
		const harness = part.registry(SessionHarness);
		const runtime = part.registry(WorkerRuntime);
		const starter = part.registry(MachineProcesses);
		const settings = part.registry(SessionSettings);
		const busy = part.writable(0);

		part.contribute(WorkerBusy, busy);
		part.onLive(async (ctx) => {
			desk.context = withChordHost(runtime.value.host, ctx);
			desk.harness = () => harness.value;
			desk.starter = () => starter.value;
			desk.activity = () => {
				const now = [...chats.values()].some(({ chat }) => chat.working) ? 1 : 0;
				if (busy.value !== now) busy.set(now);
			};
			try {
				await untilAborted(ctx);
			} finally {
				delete desk.activity;
				for (const { chat, idle } of chats.values()) {
					clearTimeout(idle);
					chat.close();
				}
				chats.clear();
				desk.requests.clear();
				steps.clear();
			}
		});
		thingHarness(part, CodingAgentKind, (things) => {
			learn.clear();
			agents.clear();
			for (const { thing, ref } of things) {
				agents.set(thing, ref.agent.value);
				learn.set(thing, (model, size) => {
					const what = `${thing}/${model}/${size}`;
					if (told.has(what)) return;
					told.add(what);
					ref.learned?.({ model, size }, BACKGROUND_CONTEXT).catch(() => {});
				});
			}
			if (things.length === 0) return {};

			const inUse = (known: SessionSettings | null | undefined): boolean => {
				if (known?.known !== true) return false;
				const choices = [known.model, ...[...known.conversations.values()].map(({ model }) => model)];
				return choices.some((choice) => choice != null && agents.has(choice.provider));
			};
			return {
				again: againWhen([settings], inUse),
				tools: inUse(settings.value) ? [stepTool(steps, agents)] : [],
				hooks: [
					hook(GenerationTask, {
						beforeRequest: async ({ messages }, api, context) => {
							const { model } = await api.agent(context);
							if (model === undefined || !agents.has(model.provider)) return undefined;
							const conversation = conversationKey(api.conversationId);
							const token = `${MARK}${conversation}`;
							const visible = receiptOf(messages, model.provider);
							const receipt =
								chats.has(`${conversation}/${model.provider}`) &&
								visible?.id.startsWith(`${model.provider}/v2:`)
									? visible
									: await previous(api, model.provider, context);
							desk.requests.set(token, { conversation, receipt });
							const mark: Message = { role: "user", content: token, timestamp: 0 };
							return { messages: [...messages, mark] };
						},
						onRunEnd: (_end, api) => {
							desk.requests.delete(`${MARK}${api.conversationId}`);
						},
					}),
				],
			};
		});
	});

	self.contribute(ModelProviderCode, [
		{ kind: CodingAgentKind.name, load: async () => provider(desk, chats, steps, learn) },
	]);
}

function provider(
	desk: Desk,
	chats: Map<string, Kept>,
	steps: Map<string, Step>,
	learn: ReadonlyMap<string, (model: string, size: number) => void>,
): Provider {
	const answer: Provider["streamSimple"] = (model, context, options) =>
		respond(model, async () => {
			const given = parseJson(options?.env?.[LAUNCH]);
			if (checkValue(Launch, given) !== undefined) throw new Error("The agent can't be started here.");

			const launch = given as Static<typeof Launch>;
			const last = context.messages.at(-1);
			const token =
				last?.role === "user" && last.timestamp === 0 && typeof last.content === "string" ? last.content : "";
			const request = desk.requests.get(token);
			desk.requests.delete(token);
			const conversation = request?.conversation;
			const messages = request ? context.messages.slice(0, -1) : context.messages;
			const harness = desk.harness();
			if (harness === undefined) throw new Error("The session is still starting. Try again.");
			const place = conversation === undefined ? undefined : await harness.location(conversation, desk.context);
			if (place === undefined && conversation !== undefined)
				throw new Error("A coding agent needs a folder to work in. Choose one below the message field.");
			const places = Object.values(harness.locations.value);
			const at = place ?? (places.length === 1 ? places[0] : undefined);
			if (at === undefined) throw new Error("Choose a single machine and folder for this agent.");
			const remote = at.machine !== launch.device;
			const key = `${conversation ?? "aside"}/${launch.thing}`;
			const scope = scopeOf(
				launch.thing,
				conversation ?? "aside",
				options?.sessionId,
				remote ? sessionScope(launch.thing, at) : at.folder,
			);
			const saved = restore(request?.receipt, scope, launch.thing);
			if (request?.receipt && (!saved || (remote && !request.receipt.id.startsWith(`${scope}/`))))
				throw new Error(
					"This agent belongs to another machine or folder, or its location is unknown. Start a new chat.",
				);
			let kept = conversation === undefined ? undefined : chats.get(key);

			if (
				kept !== undefined &&
				(kept.scope !== scope || (!saved && kept.chat.heard > 0 && !kept.chat.working && !kept.chat.peek()))
			) {
				clearTimeout(kept.idle);
				await kept.chat.stop();
				kept.chat.close();
				chats.delete(key);
				kept = undefined;
			}
			if (kept === undefined) {
				const open = async () => {
					const env = await harness.env(at, desk.context);
					const starter = desk.starter();
					if (env === undefined || starter === undefined) throw new Error("This session's machine isn't there.");
					return machinePipe(launch.agent, (opts) => starter.start(env, opts, desk.context));
				};

				const chat = new AgentChat({
					agent: remote ? launch.agent : undefined,
					activity: () => desk.activity?.(),
					open,
					folder: at.folder,
					resume: saved?.session,
					interruptedThrough: saved?.interruptedThrough,
				});
				chat.heard = saved?.heard ?? 0;
				kept = { chat, scope, idle: undefined };
				if (conversation !== undefined) chats.set(key, kept);
			}
			const { chat } = kept;
			clearTimeout(kept.idle);
			if (conversation !== undefined) {
				const held = kept;
				const rest = () => {
					clearTimeout(held.idle);
					held.idle = setTimeout(() => {
						if (chat.working) {
							rest();
							return;
						}
						chat.close();
						if (chats.get(key) === held) chats.delete(key);
					}, IDLE_MS);
					held.idle.unref();
				};
				rest();
			}
			return {
				chat,
				name: scope,
				choice: {
					model: model.id,
					effort: model.thinkingLevelMap?.[options?.reasoning ?? "off"] ?? undefined,
					mode: remote ? remoteMode(launch.agent, launch.mode) : conversation === undefined ? "" : launch.mode,
				},
				messages,
				signal: options?.signal,
				stepped: (step) => {
					const stepKey = `${key}:${step.id}`;
					steps.set(stepKey, step);
					return stepKey;
				},
				plain: conversation === undefined,
				learned: (size) => learn.get(launch.thing)?.(model.id, size),
			};
		});
	return {
		id: "acp",
		name: "Coding agents",
		auth: { apiKey: { name: "Coding agents", resolve: async () => ({ auth: {} }) } },
		getModels: () => [],

		stream: answer as unknown as Provider["stream"],
		streamSimple: answer,
	};
}

export function sessionScope(thing: string, at: { machine: string; folder: string }): string {
	return `${thing}/${createHash("sha256")
		.update(JSON.stringify([at.machine, at.folder]))
		.digest("hex")}`;
}

type Asked = { readonly request: RequestId };

function stepTool(steps: Map<string, Step>, agents: ReadonlyMap<string, AgentName>) {
	return defineTool({
		name: STEP_TOOL,
		direct: true,
		description: "Reserved: shows what a coding agent did. Never call it.",
		parameters: StepArgs,
		execute: async ({ step: id }, api, context) => {
			const step = steps.get(id);

			const over = async (running: Step): Promise<void> => {
				try {
					await running.settled(context.abortSignal);
				} catch (error) {
					steps.delete(id);
					await running.stop();
					throw error;
				}
			};
			if (step === undefined)
				return { output: [{ type: "text", text: "The agent was restarted before this was done." }], isError: true };
			const asked = checkValue(obj({ request: str() }), api.checkpoint) === undefined;
			if (asked) {
				const { request } = api.checkpoint as Asked;
				const settled = await api.readSignal(RequestSettled, request, context);
				if (settled === undefined && step.asks !== undefined)
					return { kind: "sleep", checkpoint: { request }, signals: [RequestSettled.key(request)] };
				if (step.asks !== undefined) {
					const refusal = step.asks.answers.find(({ allows }) => !allows)?.id;
					if (settled?.kind === "value") {
						const { status, result } = settled.value;
						const choice =
							typeof result === "object" && result !== null && "choice" in result ? result.choice : undefined;
						const valid = typeof choice === "string" && step.asks.answers.some((option) => option.id === choice);
						step.asks.answer(status === "resolved" && valid ? choice : refusal);
					} else {
						step.asks.answer(refusal);
					}
				}
			}
			await over(step);
			if (step.asks !== undefined) {
				const { title, detail, changes, answers } = step.asks;
				const model = (await api.agent(context)).model?.provider ?? "";
				const input = {
					agent: agents.get(model) ?? "claude",
					title: startOf(title, 2_000),
					detail: startOf(detail, 20_000),
					changes,
					answers,
				};
				const { request, status } = await raiseAsAgents(
					PermissionRequest,
					{ input, why: AGENT_TITLES[input.agent] },
					context,
				);
				if (status === "open" || status === "resolved")
					return { kind: "sleep", checkpoint: { request }, signals: [RequestSettled.key(request)] };
				step.asks.answer(undefined);
				await over(step);
			}
			steps.delete(id);
			return {
				output: [{ type: "text", text: startOf(step.text, OUTPUT_MAX) || step.title || "Done" }],
				details: { changes: step.changes },
				isError: step.status === "failed",
			};
		},

		cancel: async ({ step: id }) => {
			await steps.get(id)?.stop();
			steps.delete(id);
		},
	});
}

function parseJson(raw: string | undefined): unknown {
	if (raw === undefined) return null;
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

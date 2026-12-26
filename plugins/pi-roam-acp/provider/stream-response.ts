import type { ContentBlock } from "@agentclientprotocol/sdk";
import {
	type AssistantMessage,
	type AssistantMessageEventStream,
	createAssistantMessageEventStream,
	type Message,
	type Model,
	type Api,
} from "@earendil-works/pi-roam/v1/worker";
import { STEP_TOOL, type StepArgs } from "./contract.ts";
import { UNKNOWN_OUTCOME, unknownOutcome } from "../acp/prompt-outcome.ts";
import { endOf } from "../acp/long-text.ts";
import type { AgentChat, Choice, Step, TurnEvent } from "../acp/chat-client.ts";

export type Turn = {
	readonly chat: AgentChat;

	readonly name: string;
	readonly choice: Choice;
	readonly messages: readonly Message[];
	readonly signal: AbortSignal | undefined;

	readonly stepped: (step: Step) => string | void;

	readonly plain?: boolean;
	readonly learned: (size: number) => void;
};

const NAMING_MS = 400;
const HISTORY_MAX = 200_000;

export function respond(model: Model<Api>, begin: () => Promise<Turn>): AssistantMessageEventStream {
	const stream = createAssistantMessageEventStream();
	const message: AssistantMessage = {
		role: "assistant",
		content: [],
		api: model.api,
		provider: model.provider,
		model: model.id,
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: Date.now(),
	};
	const fail = (reason: "aborted" | "error", words: string) => {
		stream.push({ type: "error", reason, error: { ...message, stopReason: reason, errorMessage: words } });
		stream.end();
	};
	void (async () => {
		let turn: Turn | undefined;
		try {
			turn = await begin();
			turn.signal?.throwIfAborted();
			await answer(turn, message, stream);
		} catch (error) {
			if (turn?.signal?.aborted === true) {
				await turn.chat.stop();
				fail("aborted", "Stopped");
			} else if (turn && message.responseId !== undefined) {
				await turn.chat.stop();
				message.content.push({ type: "text", text: UNKNOWN_OUTCOME });
				fail("aborted", unknownOutcome(turn.chat.session, error));
			} else fail("error", error instanceof Error ? error.message : String(error));
		} finally {
			if (turn?.plain === true) turn.chat.close();
		}
	})();
	return stream;
}

async function answer(turn: Turn, message: AssistantMessage, stream: AssistantMessageEventStream): Promise<void> {
	const { chat, signal } = turn;
	let onAbort: (() => void) | undefined;
	const stopped = new Promise<never>((_, reject) => {
		onAbort = () => reject(signal?.reason);
		signal?.addEventListener("abort", onAbort, { once: true });
	});
	stopped.catch(() => {});
	try {
		const handing = hand(turn);
		handing.catch(() => {});
		await Promise.race([handing, stopped]);
		message.responseId = idOf(turn);
		stream.push({ type: "start", partial: message });
		const part = partsOf(message, stream);
		for (;;) {
			const event: TurnEvent | undefined = await Promise.race([chat.next(), stopped]);
			if (event === undefined) continue;
			if (event.kind === "text" || event.kind === "thought") {
				part.say(event.kind, event.text);
				continue;
			}
			if (event.kind === "step") {
				if (turn.plain === true) {
					event.step.asks?.answer(undefined);
					continue;
				}
				const steps = [event.step];
				for (;;) {
					if (chat.peek() === undefined) await Promise.race([named(steps), stopped]);
					if (chat.peek()?.kind !== "step") break;
					const more = await chat.next();
					if (more?.kind === "step") steps.push(more.step);
				}
				for (const step of steps) {
					const key = turn.stepped(step) ?? step.id;
					part.call(step, key);
				}
				part.close();
				spend(message, chat, false);
				message.stopReason = "toolUse";
				stream.push({ type: "done", reason: "toolUse", message });
				stream.end();
				return;
			}
			if (event.kind !== "end") continue;
			if (event.error !== undefined) {
				if (event.reason !== undefined) message.rawStopReason = event.reason;
				const notice = event.reason === undefined ? UNKNOWN_OUTCOME : event.error;
				part.say("text", message.content.length ? `\n\n${notice}` : notice);
				part.close();
				spend(message, chat, true);
				if (turn.plain === true) chat.close();
				message.stopReason = "aborted";
				stream.push({
					type: "error",
					reason: "aborted",
					error: {
						...message,
						errorMessage: event.denied ? `A permission request was denied. ${event.error}` : event.error,
					},
				});
				stream.end();
				return;
			}
			if (event.denied && wordsIn(message).trim() === "")
				part.say("text", "A permission request was denied. The agent returned no final message.");
			if (chat.waiting) {
				const { blocks, through } = chat.waiting;
				chat.waiting = undefined;
				try {
					await Promise.race([chat.choose(turn.choice), stopped]);
					signal?.throwIfAborted();
					chat.prompt(blocks, through);
				} catch (error) {
					signal?.throwIfAborted();
					part.close();
					spend(message, chat, true);
					const errorMessage = error instanceof Error ? error.message : String(error);
					stream.push({
						type: "error",
						reason: "error",
						error: { ...message, stopReason: "error", errorMessage },
					});
					stream.end();
					return;
				}
				part.say("text", "\n\n");
				continue;
			}
			part.close();
			spend(message, chat, true);
			if (chat.figures.size > 0) turn.learned(chat.figures.size);
			if (turn.plain === true) chat.close();
			message.rawStopReason = "end_turn";
			stream.push({ type: "done", reason: "stop", message });
			stream.end();
			return;
		}
	} finally {
		if (onAbort !== undefined) signal?.removeEventListener("abort", onAbort);
	}
}

const idOf = ({ name, chat }: Turn) => `${name}/${chat.session}`;

async function hand(turn: Turn): Promise<void> {
	const { chat, choice, messages, plain, signal } = turn;
	chat.rejectAll = plain === true;
	const pending = chat.working || chat.peek() !== undefined;
	const goesOn = pending && plain !== true && isAnswered(messages);
	if (pending && !goesOn) await chat.stop();
	signal?.throwIfAborted();
	if (!goesOn) {
		const boundary = chat.interruptedThrough;
		if (boundary !== undefined && !messages.some((m) => m.role === "user" && m.timestamp > boundary))
			throw new Error("Previous ACP turn interrupted. Check external changes and send a new message to continue.");
		await chat.start();
		signal?.throwIfAborted();
		await chat.choose(choice);
		signal?.throwIfAborted();
	}
	const own = idOf(turn);
	const last =
		goesOn || !chat.heard || chat.interruptedThrough !== undefined
			? -1
			: messages.findLastIndex(
					(message) =>
						message.role === "assistant" &&
						message.responseId === own &&
						message.stopReason === "stop" &&
						message.timestamp >= chat.sentThrough,
				);
	const fresh =
		last >= 0 ? messages.slice(last + 1) : messages.filter(({ timestamp }) => timestamp > chat.sentThrough);
	const through = fresh.reduce((max, message) => Math.max(max, message.timestamp), chat.sentThrough);
	if (goesOn) {
		const blocks = fresh.filter(({ role }) => role === "user").flatMap(blocksOf);
		if (blocks.length) chat.waiting = { blocks, through };
	} else chat.prompt(saidOf(fresh, messages, own), through);
}

function isAnswered(messages: readonly Message[]): boolean {
	const last = messages.findLast(({ role }) => role !== "user" && role !== "system");
	return last?.role === "toolResult" && last.toolName === STEP_TOOL;
}

function saidOf(fresh: readonly Message[], all: readonly Message[], own: string): ContentBlock[] {
	const from = fresh.findLastIndex(({ role }) => role === "assistant" || role === "toolResult") + 1;
	const record = fresh
		.slice(0, from)
		.flatMap((message) => {
			if (message.role === "assistant" && message.responseId === own) return [];
			if (message.role === "toolResult" && message.toolName !== STEP_TOOL)
				return [
					`Tool ${message.toolName}: ${message.isError ? "failed" : "completed"} (raw output not forwarded; verify before acting).`,
				];
			const text = wordsIn(message);
			return text === "" || (message.role !== "user" && message.role !== "assistant")
				? []
				: [`${message.role === "user" ? "Person" : "Assistant"}: ${text}`];
		})
		.join("\n\n");
	const said = fresh.slice(from).filter(({ role }) => role === "user");
	const content = said.flatMap(blocksOf);
	if (content.length === 0) {
		const last = all.findLast(({ role }) => role === "user");
		content.push(
			...(last === undefined || all.at(-1)?.role === "toolResult"
				? [{ type: "text" as const, text: "You were interrupted. Go on with what you were doing." }]
				: blocksOf(last)),
		);
	}
	return record === ""
		? content
		: [
				{
					type: "text",
					text: `<conversation_so_far>\n${endOf(record, HISTORY_MAX)}\n</conversation_so_far>`,
				},
				...content,
			];
}

function wordsIn(message: Message): string {
	if (message.role === "system") return "";
	if (typeof message.content === "string") return withoutSender(message.content);
	return withoutSender(message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n"));
}

function blocksOf(message: Message): ContentBlock[] {
	const text = wordsIn(message);
	const images =
		message.role !== "user" || typeof message.content === "string"
			? []
			: message.content.flatMap((part) =>
					part.type === "image" ? [{ type: "image" as const, data: part.data, mimeType: part.mimeType }] : [],
				);
	return [...(text === "" ? [] : [{ type: "text" as const, text }]), ...images];
}

const withoutSender = (text: string) => text.replace(/^<sender\b[^>]*?(?:\/>|>[\s\S]*?<\/sender>)\s*/, "");

async function named(steps: readonly Step[]): Promise<void> {
	const until = Date.now() + NAMING_MS;
	while (Date.now() < until) {
		if (steps.every(({ status, asks }) => status !== "running" || asks !== undefined)) return;

		await new Promise((resolve) => setTimeout(resolve, 40));
	}
}

function spend(message: AssistantMessage, chat: AgentChat, ended: boolean): void {
	const { usage } = message;
	const { figures, last } = chat;
	if (ended && last !== undefined) {
		usage.input = last.inputTokens;
		usage.output = last.outputTokens;
		usage.cacheRead = last.cachedReadTokens ?? 0;
		usage.cacheWrite = last.cachedWriteTokens ?? 0;
	}

	usage.totalTokens = figures.used;
	usage.cost.total = Math.max(figures.cost - chat.told, 0);
	chat.told = figures.cost;
}

function partsOf(message: AssistantMessage, stream: AssistantMessageEventStream) {
	const at = () => message.content.length - 1;
	const close = () => {
		const part = message.content.at(-1);
		if (part?.type === "text")
			stream.push({ type: "text_end", contentIndex: at(), content: part.text, partial: message });
		if (part?.type === "thinking")
			stream.push({ type: "thinking_end", contentIndex: at(), content: part.thinking, partial: message });
	};
	return {
		close,
		say(kind: "text" | "thought", delta: string) {
			let part = message.content.at(-1);
			if (part?.type !== (kind === "text" ? "text" : "thinking")) {
				close();
				part = kind === "text" ? { type: "text", text: "" } : { type: "thinking", thinking: "" };
				message.content.push(part);
				const start = kind === "text" ? "text_start" : "thinking_start";
				stream.push({ type: start, contentIndex: at(), partial: message });
			}
			if (part.type === "text") part.text += delta;
			if (part.type === "thinking") part.thinking += delta;
			const type = kind === "text" ? "text_delta" : "thinking_delta";
			stream.push({ type, contentIndex: at(), delta, partial: message });
		},
		call(step: Step, key: string) {
			close();
			const args: StepArgs = { step: key, title: step.title, kind: step.kind };
			const toolCall = { type: "toolCall" as const, id: key, name: STEP_TOOL, arguments: args };
			message.content.push(toolCall);
			stream.push({ type: "toolcall_start", contentIndex: at(), partial: message });
			stream.push({ type: "toolcall_end", contentIndex: at(), toolCall, partial: message });
		},
	};
}

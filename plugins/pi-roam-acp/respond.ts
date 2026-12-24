// One request of Pi's chat answered by a coding agent: the turn under way goes on, or a new one starts with what was said
// since; it ends where the agent takes a step (a tool call for Pi) or is done.
import type { ContentBlock } from "@agentclientprotocol/sdk";
import {
	type AssistantMessage,
	type AssistantMessageEventStream,
	createAssistantMessageEventStream,
	type Message,
	type Model,
	type Api,
} from "@earendil-works/pi-roam/v1/worker";
import { ALLOW_ALL, STEP_TOOL, type StepArgs } from "./agent-contract.ts";
import type { AgentChat, Choice, Step, TurnEvent } from "./bridge.ts";

export type Turn = {
	readonly chat: AgentChat;
	/** Which agent it is: its answers carry it with its session, to go on with them later. */
	readonly name: string;
	readonly choice: Choice;
	readonly messages: readonly Message[];
	readonly signal: AbortSignal | undefined;
	/** The agent took a step: Pi's tool call finds it by its id. */
	readonly stepped: (step: Step) => void;
	/** Steps Pi can't show (a request outside a chat) pass by. */
	readonly plain?: boolean;
	readonly learned: (size: number) => void;
};

/** How long a step may take to say what it is before it shows. */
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
			} else fail("error", error instanceof Error ? error.message : String(error));
		}
	})();
	return stream;
}

async function answer(turn: Turn, message: AssistantMessage, stream: AssistantMessageEventStream): Promise<void> {
	const { chat, signal } = turn;
	const stopped = new Promise<never>((_, reject) => {
		signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
	});
	stopped.catch(() => {});
	await Promise.race([hand(turn), stopped]);
	message.responseId = idOf(turn);
	stream.push({ type: "start", partial: message });
	const part = partsOf(message, stream);
	for (;;) {
		// oxlint-disable-next-line no-await-in-loop -- the agent's words, one after the other.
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
			// Steps taken at once are one round of calls, as a model's are.
			for (;;) {
				// oxlint-disable-next-line no-await-in-loop -- waits for what comes with it.
				if (chat.peek() === undefined) await Promise.race([named(steps), stopped]);
				if (chat.peek()?.kind !== "step") break;
				// oxlint-disable-next-line no-await-in-loop
				const more = await chat.next();
				if (more?.kind === "step") steps.push(more.step);
			}
			for (const step of steps) {
				turn.stepped(step);
				part.call(step);
			}
			part.close();
			spend(message, chat, false);
			message.stopReason = "toolUse";
			stream.push({ type: "done", reason: "toolUse", message });
			stream.end();
			return;
		}
		if (event.kind !== "end") continue;
		if (event.error !== undefined) throw new Error(event.error);
		// Said while it worked: its next turn, in the same answer.
		if (chat.waiting.length > 0) {
			chat.prompt(chat.waiting.splice(0));
			part.say("text", "\n\n");
			continue;
		}
		part.close();
		spend(message, chat, true);
		if (chat.figures.size > 0) turn.learned(chat.figures.size);
		stream.push({ type: "done", reason: "stop", message });
		stream.end();
		return;
	}
}

const idOf = ({ name, chat }: Turn) => `${name}/${chat.session}`;

/** Gives the agent what was said since it last heard; a turn under way gets it when it is over. */
async function hand(turn: Turn): Promise<void> {
	const { chat, choice, messages, plain } = turn;
	chat.allowAll = choice.mode === ALLOW_ALL && plain !== true;
	const goesOn = chat.working && plain !== true && isAnswered(messages);
	if (chat.working && !goesOn) await chat.stop();
	if (!goesOn) {
		await chat.start();
		await chat.choose(choice);
	}
	const fresh = messages.filter(({ timestamp }) => timestamp > chat.heard);
	const said = fresh.filter(({ role }) => role === "user");
	const content = goesOn ? said.flatMap(blocksOf) : saidOf(fresh, messages, idOf(turn));
	chat.heard = Math.max(chat.heard, ...messages.map(({ timestamp }) => timestamp));
	if (goesOn) chat.waiting.push(...content);
	else chat.prompt(content);
}

/** Whether Pi's last messages are the results of the agent's own steps. */
function isAnswered(messages: readonly Message[]): boolean {
	const last = messages.findLast(({ role }) => role !== "user" && role !== "system");
	return last?.role === "toolResult" && last.toolName === STEP_TOOL;
}

/** The new messages for a turn: what others said since then first, as a record. */
function saidOf(fresh: readonly Message[], all: readonly Message[], own: string): ContentBlock[] {
	const from = fresh.findLastIndex(({ role }) => role === "assistant" || role === "toolResult") + 1;
	const record = fresh
		.slice(0, from)
		.flatMap((message) => {
			// Its own words it knows, unless its session is a new one.
			if (message.role === "assistant" && message.responseId === own) return [];
			const text = wordsIn(message);
			return text === "" || (message.role !== "user" && message.role !== "assistant")
				? []
				: [`${message.role === "user" ? "Person" : "Assistant"}: ${text}`];
		})
		.join("\n\n");
	const said = fresh.slice(from).filter(({ role }) => role === "user");
	const content = said.flatMap(blocksOf);
	if (content.length === 0) {
		// A turn cut short by a restart, or an answer asked for again.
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
					text: `<conversation_so_far>\n${record.slice(-HISTORY_MAX)}\n</conversation_so_far>`,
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

/** Pi heads each message with who sent it, for its own agent. */
const withoutSender = (text: string) => text.replace(/^<sender\b[^>]*?(?:\/>|>[\s\S]*?<\/sender>)\s*/, "");

/** Resolves once every step says what it is, or after a moment. */
async function named(steps: readonly Step[]): Promise<void> {
	const until = Date.now() + NAMING_MS;
	while (Date.now() < until) {
		if (steps.every(({ status, asks }) => status !== "running" || asks !== undefined)) return;
		// oxlint-disable-next-line no-await-in-loop -- a short wait, a few times.
		await new Promise((resolve) => setTimeout(resolve, 40));
	}
}

/** The answer's figures. A step's request has none of its own: agents count a turn, told with its end. */
function spend(message: AssistantMessage, chat: AgentChat, ended: boolean): void {
	const { usage } = message;
	const { figures, last } = chat;
	if (ended && last !== undefined) {
		usage.input = last.inputTokens;
		usage.output = last.outputTokens;
		usage.cacheRead = last.cachedReadTokens ?? 0;
		usage.cacheWrite = last.cachedWriteTokens ?? 0;
	}
	// How full its context is: a turn's tokens count each of its own requests again.
	usage.totalTokens = figures.used;
	usage.cost.total = Math.max(figures.cost - chat.told, 0);
	chat.told = figures.cost;
}

/** Writes `message`'s parts as they come, each told to `stream`. */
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
		call(step: Step) {
			close();
			const args: StepArgs = { step: step.id, title: step.title, kind: step.kind };
			const toolCall = { type: "toolCall" as const, id: step.id, name: STEP_TOOL, arguments: args };
			message.content.push(toolCall);
			stream.push({ type: "toolcall_start", contentIndex: at(), partial: message });
			stream.push({ type: "toolcall_end", contentIndex: at(), toolCall, partial: message });
		},
	};
}

// One agent at work: its process, the protocol's connection to it, and what its session shows now (`Live`). It knows
// nothing of Pi: it tells its host what changed (`changed`) and which rows are finished (`finished`). A turn runs until
// the agent ends it, whoever is watching.
import { type ChildProcess, spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import { type ClientConnection, client, methods, ndJsonStream } from "@agentclientprotocol/sdk";
import type {
	NewSessionRequest,
	RequestPermissionRequest,
	RequestPermissionResponse,
	SessionConfigOption,
	SessionUpdate,
	ToolCallContent,
	ToolCallUpdate,
} from "@agentclientprotocol/sdk";
import { type Ask, type FileChange, type Item, type Live, type Option, RESTING } from "./contract.ts";
import type { Program } from "./programs.ts";

export type RunHost = {
	readonly program: () => Promise<Program>;
	readonly folder: string;
	/** The agent's own id of the session, to go on with an earlier one. */
	readonly resume: string | undefined;
	readonly nextSeq: number;
	readonly now: () => Item["at"];
	readonly changed: (live: Live) => void;
	readonly finished: (items: readonly Item[]) => Promise<unknown>;
	readonly started: (agentSession: string) => void;
	readonly idleMs?: number;
};

/** An agent nobody writes to for this long is let go; the next message starts it again where it was. */
const IDLE_MS = 10 * 60_000;
/** How often a page hears of streamed text at most. */
const TICK_MS = 80;
const TEXT_MAX = 200_000;

export class AgentRun {
	#host: RunHost;
	#live: Live = RESTING;
	#seq: number;
	#resume: string | undefined;
	#child: ChildProcess | undefined;
	#connection: ClientConnection | undefined;
	#starting: Promise<ClientConnection> | undefined;
	#session = "";
	#tools = new Map<string, number>();
	#waiting = new Map<string, (answer: RequestPermissionResponse) => void>();
	#tick: NodeJS.Timeout | undefined;
	#idle: NodeJS.Timeout | undefined;
	#replaying = false;
	#closed = false;
	#stderr = "";

	constructor(host: RunHost) {
		this.#host = host;
		this.#seq = host.nextSeq;
		this.#resume = host.resume;
	}

	get live(): Live {
		return this.#live;
	}

	/** Starts the agent unless it runs; its options show then. */
	async wake(): Promise<void> {
		await this.#connect();
		this.#rest();
	}

	/** Hands `text` to the agent. Resolves once it is on its way; the turn goes on by itself. */
	async send(text: string): Promise<void> {
		if (this.#live.state === "working" || this.#live.state === "asking" || this.#live.state === "starting")
			throw new Error("The agent is still working. Stop it or wait for it to finish.");
		clearTimeout(this.#idle);
		this.#add({ kind: "user", text, status: "done" });
		this.#show({ state: "starting", error: "" });
		void this.#turn(text);
	}

	async #turn(text: string): Promise<void> {
		let error = "";
		try {
			const connection = await this.#connect();
			this.#show({ state: "working" });
			await connection.agent.request(methods.agent.session.prompt, {
				sessionId: this.#session,
				prompt: [{ type: "text", text }],
			});
		} catch (caught) {
			error = this.#closed ? "" : wordsOf(caught, this.#stderr);
		}
		// Some agents say why they failed as an answer too: said once.
		const said = this.#live.items.at(-1)?.text.trim();
		if (error !== "" && said !== error.trim()) this.#add({ kind: "error", text: error, status: "failed" });
		this.#cancelAsks();
		const items = this.#live.items.map((item) =>
			item.status === "running" ? { ...item, status: "done" as const } : item,
		);
		this.#tools.clear();
		// The rows are stored before they leave `live`, so a page never sees a moment without them.
		try {
			await this.#host.finished(items);
		} catch (caught) {
			error ||= wordsOf(caught, "");
		}
		this.#show({ state: "resting", error, items: [] });
		this.#rest();
	}

	async stop(): Promise<void> {
		this.#cancelAsks();
		if (this.#connection !== undefined && this.#live.state !== "resting")
			await this.#connection.agent.notify(methods.agent.session.cancel, { sessionId: this.#session });
	}

	answer(ask: string, answer: string): void {
		const settle = this.#waiting.get(ask);
		const known = this.#live.asks.find(({ id }) => id === ask)?.answers.some(({ id }) => id === answer);
		if (settle === undefined || known !== true) throw new Error("This question was answered already.");
		this.#settled(ask);
		settle({ outcome: { outcome: "selected", optionId: answer } });
	}

	async setOption(option: string, value: string): Promise<void> {
		const connection = await this.#connect();
		const { configOptions } = await connection.agent.request(methods.agent.session.setConfigOption, {
			sessionId: this.#session,
			configId: option,
			value,
		});
		this.#show({ options: optionsOf(configOptions) });
		this.#rest();
	}

	/** Ends the process; a turn under way ends with it. */
	close(): void {
		this.#closed = true;
		this.#letGo();
	}

	#letGo(): void {
		clearTimeout(this.#idle);
		clearTimeout(this.#tick);
		this.#tick = undefined;
		this.#cancelAsks();
		this.#connection?.close();
		this.#connection = undefined;
		this.#starting = undefined;
		const child = this.#child;
		this.#child = undefined;
		if (child === undefined || child.exitCode !== null) return;
		child.kill("SIGTERM");
		setTimeout(() => child.exitCode === null && child.kill("SIGKILL"), 3_000).unref();
	}

	#rest(): void {
		clearTimeout(this.#idle);
		if (this.#live.state !== "resting") return;
		this.#idle = setTimeout(() => this.#letGo(), this.#host.idleMs ?? IDLE_MS);
		this.#idle.unref();
	}

	#connect(): Promise<ClientConnection> {
		// The connection may end a moment before its process is seen to: a new one then, never the ended one.
		if (this.#connection?.signal.aborted === true) this.#letGo();
		if (this.#connection !== undefined) return Promise.resolve(this.#connection);
		this.#starting ??= this.#start().catch((error) => {
			this.#letGo();
			throw error;
		});
		return this.#starting;
	}

	async #start(): Promise<ClientConnection> {
		const { file, args, env } = await this.#host.program();
		if (this.#closed) throw new Error("The session was closed.");
		this.#stderr = "";
		const child = spawn(file, [...args], { cwd: this.#host.folder, env, stdio: ["pipe", "pipe", "pipe"] });
		this.#child = child;
		child.stderr.on("data", (data: Buffer) => {
			this.#stderr = (this.#stderr + data.toString()).slice(-2_000);
		});
		const failed = new Promise<never>((_, reject) => child.once("error", reject));
		failed.catch(() => {});
		child.stdin.on("error", () => {});
		// Cast: Node's stream type is the web's here but for its buffer's.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		const output = Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>;
		const connection = client({ name: "pi-roam-acp" })
			.onNotification(methods.client.session.update, ({ params }) => this.#update(params.update))
			.onRequest(methods.client.session.requestPermission, ({ params }) => this.#ask(params))
			.connect(ndJsonStream(Writable.toWeb(child.stdin), output));
		child.once("exit", () => {
			if (this.#child === child) this.#letGo();
		});
		const { agent } = connection;
		const { agentCapabilities } = await Promise.race([
			agent.request(methods.agent.initialize, {
				protocolVersion: 1,
				clientInfo: { name: "pi-roam-acp", version: "0.1.0" },
				clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
			}),
			failed,
		]);
		const at: NewSessionRequest = { cwd: this.#host.folder, mcpServers: [] };
		let options: readonly SessionConfigOption[] | null | undefined;
		if (this.#resume !== undefined && agentCapabilities?.sessionCapabilities?.resume != null) {
			this.#session = this.#resume;
			// What it did before is in the transcript already: anything it tells again is dropped.
			this.#replaying = true;
			try {
				({ configOptions: options } = await agent.request(methods.agent.session.resume, {
					...at,
					sessionId: this.#resume,
				}));
			} finally {
				this.#replaying = false;
			}
		} else {
			const made = await agent.request(methods.agent.session.new, at);
			this.#session = made.sessionId;
			this.#resume = made.sessionId;
			options = made.configOptions;
			this.#host.started(made.sessionId);
		}
		this.#connection = connection;
		this.#show({ options: optionsOf(options) });
		return connection;
	}

	#ask(request: RequestPermissionRequest): Promise<RequestPermissionResponse> {
		const id = `${this.#seq}-${this.#waiting.size}-${request.toolCall.toolCallId}`.slice(0, 200);
		const ask: Ask = {
			id,
			title: request.toolCall.title ?? "The agent asks for permission",
			detail: detailOf(request.toolCall),
			changes: changesOf(request.toolCall.content ?? []),
			answers: request.options.map(({ optionId, name, kind }) => ({
				id: optionId,
				name,
				allows: kind.startsWith("allow"),
			})),
		};
		return new Promise((resolve) => {
			this.#waiting.set(id, resolve);
			this.#show({ state: "asking", asks: [...this.#live.asks, ask] });
		});
	}

	#settled(id: string): void {
		this.#waiting.delete(id);
		const asks = this.#live.asks.filter((ask) => ask.id !== id);
		this.#show({ asks, state: asks.length > 0 ? "asking" : "working" });
	}

	#cancelAsks(): void {
		for (const settle of this.#waiting.values()) settle({ outcome: { outcome: "cancelled" } });
		this.#waiting.clear();
		if (this.#live.asks.length > 0) this.#show({ asks: [], state: "working" });
	}

	#update(update: SessionUpdate): void {
		if (this.#replaying) return;
		switch (update.sessionUpdate) {
			case "agent_message_chunk":
				if (update.content.type === "text") this.#stream("agent", update.content.text);
				return;
			case "agent_thought_chunk":
				if (update.content.type === "text") this.#stream("thought", update.content.text);
				return;
			case "tool_call":
			case "tool_call_update":
				this.#tool(update);
				return;
			case "config_option_update":
				this.#show({ options: optionsOf(update.configOptions) });
				return;
			case "usage_update":
				this.#later({ used: update.used, size: update.size });
				return;
			default:
		}
	}

	/** Text joins the row it goes on with; anything else in between starts a new one. */
	#stream(kind: "agent" | "thought", text: string): void {
		const last = this.#live.items.at(-1);
		if (last?.kind !== kind) {
			this.#add({ kind, text, status: "running" });
			return;
		}
		const joined = { ...last, text: (last.text + text).slice(0, TEXT_MAX) };
		this.#later({ items: [...this.#live.items.slice(0, -1), joined] });
	}

	#tool(call: ToolCallUpdate): void {
		const status = call.status === "completed" ? "done" : call.status === "failed" ? "failed" : "running";
		const seq = this.#tools.get(call.toolCallId);
		const before = this.#live.items.find((item) => item.seq === seq);
		const next = {
			title: call.title ?? before?.title ?? "",
			text: call.content == null ? (before?.text ?? "") : textOf(call.content),
			changes: call.content == null ? (before?.changes ?? []) : changesOf(call.content),
			status: call.status == null ? (before?.status ?? status) : status,
		} as const;
		if (before === undefined) {
			this.#tools.set(call.toolCallId, this.#seq);
			this.#add({ kind: "tool", ...next });
			return;
		}
		this.#later({ items: this.#live.items.map((item) => (item === before ? { ...before, ...next } : item)) });
	}

	#add(item: Pick<Item, "kind" | "text" | "status"> & Partial<Item>): void {
		const row: Item = { title: "", changes: [], at: this.#host.now(), ...item, seq: this.#seq++ };
		this.#later({ items: [...this.#live.items, row] });
	}

	#show(change: Partial<Live>): void {
		this.#live = { ...this.#live, ...change };
		clearTimeout(this.#tick);
		this.#tick = undefined;
		this.#host.changed(this.#live);
	}

	/** Shows `change` with whatever else comes within a tick. */
	#later(change: Partial<Live>): void {
		this.#live = { ...this.#live, ...change };
		this.#tick ??= setTimeout(() => this.#show({}), TICK_MS);
	}
}

function optionsOf(options: readonly SessionConfigOption[] | null | undefined): Option[] {
	return (options ?? []).flatMap((option) =>
		option.type !== "select"
			? []
			: [
					{
						id: option.id,
						name: option.name,
						value: option.currentValue,
						choices: option.options
							.flatMap((choice) => ("options" in choice ? choice.options : [choice]))
							.map(({ value, name }) => ({ value, name })),
					},
				],
	);
}

const textOf = (content: readonly ToolCallContent[]): string =>
	content
		.flatMap((part) => (part.type === "content" && part.content.type === "text" ? [part.content.text] : []))
		.join("\n")
		.slice(0, TEXT_MAX);

const changesOf = (content: readonly ToolCallContent[]): FileChange[] =>
	content.flatMap((part) =>
		part.type === "diff" ? [{ path: part.path, before: part.oldText ?? "", after: part.newText }] : [],
	);

/** What a permission is for: the command, else what the call says of itself. */
function detailOf(call: ToolCallUpdate): string {
	const input = call.rawInput;
	if (typeof input === "object" && input !== null && "command" in input) {
		const { command } = input;
		if (typeof command === "string") return command;
		if (Array.isArray(command)) return command.join(" ");
	}
	return textOf(call.content ?? []);
}

function wordsOf(error: unknown, stderr: string): string {
	const said = error instanceof Error ? error.message : String(error);
	const last = stderr.trim().split("\n").at(-1) ?? "";
	return /closed|EPIPE|ended/i.test(said) && last !== "" ? `The agent ended: ${last}` : said;
}

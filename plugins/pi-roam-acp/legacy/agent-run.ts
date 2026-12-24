import { type ChildProcess, spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import { type ClientConnection, client, methods, ndJsonStream } from "@agentclientprotocol/sdk/unstable";
import type {
	NewSessionRequest,
	RequestPermissionRequest,
	RequestPermissionResponse,
	SessionConfigOption,
	SessionUpdate,
	ToolCallUpdate,
} from "@agentclientprotocol/sdk/unstable";
import { changesOf, detailOf, optionsOf, textOf, toolOf, wordsOf } from "../acp/protocol-parse.ts";
import type { Program } from "../acp/programs.ts";
import { type Ask, type Item, type Live, RESTING, type Sender, type Tokens, type Usage } from "../contract.ts";

export type RunHost = {
	readonly program: () => Promise<Program>;
	readonly folder: string;

	readonly resume: string | undefined;
	readonly nextSeq: number;
	readonly now: () => Item["at"];
	readonly changed: (live: Live) => void;

	readonly usage: Usage;

	readonly finished: (items: readonly Item[], usage: Usage) => Promise<unknown>;
	readonly started: (agentSession: string) => void;
	readonly idleMs?: number;
};

const IDLE_MS = 10 * 60_000;

const TICK_MS = 80;
const TEXT_MAX = 200_000;

export class AgentRun {
	#host: RunHost;
	#live: Live;

	#priced = 0;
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
		this.#live = { ...RESTING, usage: host.usage };
		this.#seq = host.nextSeq;
		this.#resume = host.resume;
	}

	get live(): Live {
		return this.#live;
	}

	async wake(): Promise<void> {
		await this.#connect();
		this.#rest();
	}

	async send(text: string, from?: Sender): Promise<void> {
		if (this.#live.state === "working" || this.#live.state === "asking" || this.#live.state === "starting")
			throw new Error("The agent is still working. Stop it or wait for it to finish.");
		clearTimeout(this.#idle);
		this.#add({ kind: "user", text, status: "done", ...(from === undefined ? {} : { from }) });
		this.#show({ state: "starting", error: "" });
		void this.#turn(text);
	}

	async #turn(text: string): Promise<void> {
		let error = "";
		const costBefore = this.#live.usage.cost ?? 0;
		try {
			const connection = await this.#connect();
			this.#show({ state: "working" });
			const { usage } = await connection.agent.request(methods.agent.session.prompt, {
				sessionId: this.#session,
				prompt: [{ type: "text", text }],
			});
			if (usage != null)
				this.#spent({
					input: usage.inputTokens,
					read: usage.cachedReadTokens ?? 0,
					written: usage.cachedWriteTokens ?? 0,
					output: usage.outputTokens,
				});
		} catch (caught) {
			error = this.#closed ? "" : wordsOf(caught, this.#stderr);
		}

		const said = this.#live.items.at(-1)?.text.trim();
		if (error !== "" && said !== error.trim()) this.#add({ kind: "error", text: error, status: "failed" });
		this.#cancelAsks();
		const items = this.#live.items.map((item) =>
			item.status === "running" ? { ...item, status: "done" as const } : item,
		);
		this.#tools.clear();
		const { usage } = this.#live;
		if (usage.cost !== undefined)
			this.#later({ usage: { ...usage, lastCost: Math.max(usage.cost - costBefore, 0) } });

		if (this.#closed) return;
		let saved = false;
		try {
			await this.#host.finished(items, this.#live.usage);
			saved = true;
		} catch (caught) {
			error ||= wordsOf(caught, "");
		}
		if (this.#closed) return;
		this.#show({ state: "resting", error, items: saved ? [] : items });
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
		this.#priced = 0;
		const child = spawn(file, [...args], { cwd: this.#host.folder, env, stdio: ["pipe", "pipe", "pipe"] });
		this.#child = child;
		child.stderr.on("data", (data: Buffer) => {
			this.#stderr = (this.#stderr + data.toString()).slice(-2_000);
		});
		const failed = new Promise<never>((_, reject) => child.once("error", reject));
		failed.catch(() => {});
		child.stdin.on("error", () => {});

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

			this.#replaying = true;
			try {
				({ configOptions: options } = await agent.request(methods.agent.session.resume, {
					...at,
					sessionId: this.#resume,
				}));
			} catch {
				this.#session = "";
				this.#resume = undefined;
			} finally {
				this.#replaying = false;
			}
		} else {
			this.#session = "";
		}
		if (this.#session === "") {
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
				this.#used(update.used, update.size, update.cost ?? undefined);
				return;
			default:
		}
	}

	#used(used: number, size: number, cost: { readonly amount: number; readonly currency: string } | undefined): void {
		const usage = { ...this.#live.usage, size, ...(used > 0 ? { used } : {}) };
		if (cost?.currency === "USD") {
			const before = usage.cost ?? 0;
			usage.cost =
				this.#priced === 0 && cost.amount >= before
					? cost.amount
					: before + cost.amount - (cost.amount >= this.#priced ? this.#priced : 0);
			this.#priced = cost.amount;
		}
		this.#later({ usage });
	}

	#spent(last: Tokens): void {
		const { usage } = this.#live;
		const { total } = usage;
		this.#later({
			usage: {
				...usage,
				last,
				total: {
					input: total.input + last.input,
					read: total.read + last.read,
					written: total.written + last.written,
					output: total.output + last.output,
				},
			},
		});
	}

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
			tool: call.kind == null ? (before?.tool ?? "other") : toolOf(call.kind),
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

	#later(change: Partial<Live>): void {
		this.#live = { ...this.#live, ...change };
		this.#tick ??= setTimeout(() => this.#show({}), TICK_MS);
	}
}

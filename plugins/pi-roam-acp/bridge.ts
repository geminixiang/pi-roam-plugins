// A coding agent as a model of Pi's own chat, over the Agent Client Protocol. One `AgentChat` is one conversation's
// agent: its process and its session there. A turn of the agent is several requests of Pi's: each ends where the agent
// starts a step, which Pi runs as a tool call (`step`), and the next request goes on with the same turn. Nothing of Pi
// Roam here but pi-ai's messages, so it runs against a stand-in agent.
import {
	type ClientConnection,
	client,
	type ContentBlock,
	methods,
	ndJsonStream,
	type NewSessionRequest,
	type PermissionOption,
	type RequestPermissionRequest,
	type RequestPermissionResponse,
	type SessionConfigOption,
	type SessionUpdate,
	type ToolCallUpdate,
	type Usage as TurnUsage,
} from "@agentclientprotocol/sdk/unstable";
import { ALLOW_ALL, NEVER_ASK } from "./agent-contract.ts";
import { changesOf, detailOf, optionsOf, textOf, toolOf, wordsOf } from "./agent-run.ts";
import type { FileChange, Option, ToolKind } from "./contract.ts";

/** The agent's process, wherever it runs. */
export type Pipe = {
	readonly input: WritableStream<Uint8Array>;
	readonly output: ReadableStream<Uint8Array>;
	/** What it said last on its error output. */
	stderr(): string;
	readonly ended: Promise<unknown>;
	close(): void;
};

export type Permission = {
	readonly title: string;
	readonly detail: string;
	readonly changes: FileChange[];
	readonly answers: { id: string; name: string; allows: boolean }[];
};

/** What a request asks the agent to work with; each only where the agent offers it. */
export type Choice = { readonly model: string; readonly effort: string | undefined; readonly mode: string };

/** One step of the agent, which Pi shows as a tool call. */
export class Step {
	readonly id: string;
	title = "";
	kind: ToolKind = "other";
	text = "";
	changes: FileChange[] = [];
	status: "running" | "done" | "failed" = "running";
	/** The permission it waits for. */
	asks: (Permission & { readonly answer: (id: string | undefined) => void }) | undefined;
	/** Stops the agent's whole turn: a person stopped Pi while this step ran. */
	readonly stop: () => Promise<void>;
	#watching = new Set<() => void>();

	constructor(id: string, stop: () => Promise<void>) {
		this.id = id;
		this.stop = stop;
	}

	changed(): void {
		for (const look of this.#watching) look();
	}

	/** Resolves once the step is over or asks; rejects when `signal` ends first. */
	settled(signal: AbortSignal | undefined): Promise<void> {
		return new Promise((resolve, reject) => {
			const stop = () => {
				this.#watching.delete(look);
				signal?.removeEventListener("abort", aborted);
			};
			const look = () => {
				if (this.status === "running" && this.asks === undefined) return;
				stop();
				resolve();
			};
			const aborted = () => {
				stop();
				reject(signal?.reason);
			};
			if (signal?.aborted === true) return reject(signal.reason);
			this.#watching.add(look);
			signal?.addEventListener("abort", aborted);
			look();
		});
	}
}

export type TurnEvent =
	| { readonly kind: "text" | "thought"; readonly text: string }
	| { readonly kind: "step"; readonly step: Step }
	| { readonly kind: "end"; readonly error: string | undefined; readonly aborted: boolean };

export type Figures = {
	/** Tokens in the agent's context, and how many fit (0: not said). */
	used: number;
	size: number;
	/** The conversation's price so far, as the agent counts it. */
	cost: number;
};

export class AgentChat {
	readonly #open: () => Promise<Pipe>;
	readonly #folder: string;
	#resume: string | undefined;
	#pipe: Pipe | undefined;
	#connection: ClientConnection | undefined;
	#starting: Promise<ClientConnection> | undefined;
	#options: readonly Option[] = [];
	#images = false;
	#replaying = false;
	#steps = new Map<string, Step>();
	#events: TurnEvent[] = [];
	#wake: (() => void) | undefined;
	#turn: Promise<void> | undefined;
	/** What of its price Pi was told. */
	told = 0;
	readonly figures: Figures = { used: 0, size: 0, cost: 0 };
	/** The last turn's tokens. */
	last: TurnUsage | undefined;
	/** The newest message of Pi's conversation the agent has. */
	heard = 0;
	/** What was said while a turn went on: the agent gets it when that turn is over. */
	waiting: ContentBlock[] = [];
	session = "";
	/** Answers yes to whatever the agent asks: an agent may have no mode of its own that never does. */
	allowAll = false;

	constructor(at: {
		readonly open: () => Promise<Pipe>;
		readonly folder: string;
		readonly resume?: string | undefined;
	}) {
		this.#open = at.open;
		this.#folder = at.folder;
		this.#resume = at.resume;
	}

	get working(): boolean {
		return this.#turn !== undefined;
	}

	get options(): readonly Option[] {
		return this.#options;
	}

	/** Starts the agent unless it runs. Answers whether it still knows this conversation. */
	async start(): Promise<boolean> {
		await this.#connect();
		return this.#resume === this.session;
	}

	async choose({ model, effort, mode }: Choice): Promise<void> {
		// The model first: what an agent offers beside it may depend on it.
		await this.#set("model", model);
		if (effort !== undefined) await this.#set("effort", effort);
		if (mode === ALLOW_ALL) {
			const own = optionOf(this.#options, "mode")?.choices.find(({ value }) => NEVER_ASK.includes(value));
			if (own !== undefined) await this.#set("mode", own.value);
		} else if (mode !== "") await this.#set("mode", mode);
	}

	/** Hands the agent a message; its turn goes on by itself and tells `next`. */
	prompt(content: readonly ContentBlock[]): void {
		const connection = this.#connection;
		if (connection === undefined || this.#turn !== undefined) throw new Error("The agent is not ready.");
		const prompt = this.#images ? [...content] : content.filter(({ type }) => type !== "image");
		this.last = undefined;
		this.#turn = (async () => {
			let error: string | undefined;
			let aborted = false;
			try {
				const { stopReason, usage } = await connection.agent.request(methods.agent.session.prompt, {
					sessionId: this.session,
					prompt,
				});
				aborted = stopReason === "cancelled";
				this.last = usage ?? undefined;
			} catch (caught) {
				error = wordsOf(caught, this.#pipe?.stderr() ?? "");
			}
			for (const step of this.#steps.values()) {
				step.asks?.answer(undefined);
				if (step.status === "running") step.status = "done";
				step.changed();
			}
			this.#steps.clear();
			this.#turn = undefined;
			this.#tell({ kind: "end", error, aborted });
		})();
	}

	/** The turn's next event; `undefined` when none came within `ms`. */
	async next(ms?: number): Promise<TurnEvent | undefined> {
		if (this.#events.length === 0) {
			let timer: NodeJS.Timeout | undefined;
			await new Promise<void>((resolve) => {
				this.#wake = resolve;
				if (ms !== undefined) timer = setTimeout(resolve, ms);
			});
			clearTimeout(timer);
			this.#wake = undefined;
		}
		return this.#events.shift();
	}

	/** The next event, left where it is. */
	peek(): TurnEvent | undefined {
		return this.#events[0];
	}

	/** Stops the turn under way and forgets what it still says. */
	async stop(): Promise<void> {
		const turn = this.#turn;
		this.waiting = [];
		if (turn !== undefined) {
			for (const step of this.#steps.values()) step.asks?.answer(undefined);
			await this.#connection?.agent
				.notify(methods.agent.session.cancel, { sessionId: this.session })
				.catch(() => {});
			let timer: NodeJS.Timeout | undefined;
			const late = new Promise<"late">((resolve) => {
				timer = setTimeout(() => resolve("late"), STOP_MS);
			});
			// An agent that doesn't stop is ended: its session is still there to go on with.
			if ((await Promise.race([turn, late])) === "late") {
				this.close();
				await turn;
			}
			clearTimeout(timer);
		}
		this.#events = [];
	}

	close(): void {
		this.#connection?.close();
		this.#connection = undefined;
		this.#starting = undefined;
		this.#pipe?.close();
		this.#pipe = undefined;
	}

	async #set(wanted: "model" | "effort" | "mode", value: string): Promise<void> {
		const option = optionOf(this.#options, wanted);
		if (option === undefined || option.value === value || !option.choices.some((choice) => choice.value === value))
			return;
		const { configOptions } = await (
			await this.#connect()
		).agent.request(methods.agent.session.setConfigOption, {
			sessionId: this.session,
			configId: option.id,
			value,
		});
		this.#options = optionsOf(configOptions);
	}

	#connect(): Promise<ClientConnection> {
		if (this.#connection?.signal.aborted === true) this.close();
		if (this.#connection !== undefined) return Promise.resolve(this.#connection);
		this.#starting ??= this.#begin().catch((error: unknown) => {
			const words = wordsOf(error, this.#pipe?.stderr() ?? "");
			this.close();
			throw new Error(words);
		});
		return this.#starting;
	}

	async #begin(): Promise<ClientConnection> {
		const pipe = await this.#open();
		this.#pipe = pipe;
		const connection = client({ name: "pi-roam-acp" })
			.onNotification(methods.client.session.update, ({ params }) => this.#update(params.update))
			.onRequest(methods.client.session.requestPermission, ({ params }) => this.#ask(params))
			.connect(ndJsonStream(pipe.input, pipe.output));
		void pipe.ended.catch(() => {}).then(() => connection.close());
		const { agent } = connection;
		const { agentCapabilities } = await agent.request(methods.agent.initialize, {
			protocolVersion: 1,
			clientInfo: { name: "pi-roam-acp", version: "0.3.0" },
			clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
		});
		this.#images = agentCapabilities?.promptCapabilities?.image === true;
		const at: NewSessionRequest = { cwd: this.#folder, mcpServers: [] };
		let options: readonly SessionConfigOption[] | null | undefined;
		const known = this.session === "" ? this.#resume : this.session;
		if (known !== undefined && agentCapabilities?.sessionCapabilities?.resume != null) {
			this.#replaying = true;
			try {
				({ configOptions: options } = await agent.request(methods.agent.session.resume, {
					...at,
					sessionId: known,
				}));
				this.session = known;
				this.#resume = known;
			} catch {
				// Gone on the agent's side: a new one, which is told what was said.
				this.session = "";
			} finally {
				this.#replaying = false;
			}
		} else this.session = "";
		if (this.session === "") {
			const made = await agent.request(methods.agent.session.new, at);
			this.session = made.sessionId;
			this.heard = 0;
			options = made.configOptions;
		}
		// The agent's price starts anew with its process.
		this.figures.cost = 0;
		this.told = 0;
		this.#connection = connection;
		this.#options = optionsOf(options);
		return connection;
	}

	#tell(event: TurnEvent): void {
		this.#events.push(event);
		this.#wake?.();
	}

	#update(update: SessionUpdate): void {
		if (this.#replaying) return;
		switch (update.sessionUpdate) {
			case "agent_message_chunk":
			case "agent_thought_chunk":
				if (update.content.type === "text" && update.content.text !== "")
					this.#tell({
						kind: update.sessionUpdate === "agent_message_chunk" ? "text" : "thought",
						text: update.content.text,
					});
				return;
			case "tool_call":
			case "tool_call_update":
				this.#step(update);
				return;
			case "config_option_update":
				this.#options = optionsOf(update.configOptions);
				return;
			case "usage_update":
				if (update.used > 0) this.figures.used = update.used;
				this.figures.size = update.size;
				if (update.cost?.currency === "USD") this.figures.cost = update.cost.amount;
				return;
			default:
		}
	}

	#step(call: ToolCallUpdate): Step {
		let step = this.#steps.get(call.toolCallId);
		const fresh = step === undefined;
		if (step === undefined) {
			step = new Step(call.toolCallId, () => this.stop());
			this.#steps.set(call.toolCallId, step);
		}
		if (call.title != null) step.title = call.title;
		if (call.kind != null) step.kind = toolOf(call.kind);
		if (call.content != null) {
			step.text = textOf(call.content);
			step.changes = changesOf(call.content);
		}
		if (call.status === "completed") step.status = "done";
		if (call.status === "failed") step.status = "failed";
		step.changed();
		if (fresh) this.#tell({ kind: "step", step });
		return step;
	}

	#ask({ toolCall, options }: RequestPermissionRequest): Promise<RequestPermissionResponse> {
		if (this.#turn === undefined) return Promise.resolve({ outcome: { outcome: "cancelled" } });
		const step = this.#step(toolCall);
		if (this.allowAll) {
			// Once, where the agent tells apart: nothing it keeps for later.
			const yes =
				options.find(({ kind }) => kind === "allow_once") ?? options.find(({ kind }) => kind.startsWith("allow"));
			if (yes !== undefined) return Promise.resolve({ outcome: { outcome: "selected", optionId: yes.optionId } });
		}
		return new Promise((resolve) => {
			step.asks = {
				title: step.title,
				detail: detailOf(toolCall),
				changes: step.changes,
				answers: options.map(({ optionId, name, kind }: PermissionOption) => ({
					id: optionId,
					name,
					allows: kind.startsWith("allow"),
				})),
				answer: (id) => {
					step.asks = undefined;
					resolve({
						outcome: id === undefined ? { outcome: "cancelled" } : { outcome: "selected", optionId: id },
					});
				},
			};
			step.changed();
		});
	}
}

/** How long an agent has to stop before its process is ended. */
const STOP_MS = 5_000;

const EFFORT = new Set(["effort", "reasoning_effort", "thought_level"]);

/** The agent's setting for its model, how hard it thinks, or its mode: agents name them each their own way. */
export function optionOf(options: readonly Option[], wanted: "model" | "effort" | "mode"): Option | undefined {
	return options.find(({ id }) => (wanted === "effort" ? EFFORT.has(id) : id === wanted));
}

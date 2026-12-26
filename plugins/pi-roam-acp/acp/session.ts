import {
	client,
	type ClientConnection,
	type NewSessionRequest,
	type AgentCapabilities,
	methods,
	ndJsonStream,
	type RequestPermissionRequest,
	type RequestPermissionResponse,
	type SessionUpdate,
} from "@agentclientprotocol/sdk/unstable";
import { optionsOf, wordsOf } from "./protocol-parse.ts";
import type { AgentName, Option } from "./types.ts";

export type Pipe = {
	readonly input: WritableStream<Uint8Array>;
	readonly output: ReadableStream<Uint8Array>;
	stderr(): string;
	readonly ended: Promise<unknown>;
	close(): void;
};

type Host = {
	open(): Promise<Pipe>;
	folder: string;
	agent?: AgentName | undefined;
	resume?: string | undefined;
	onRestoreFailure: "fail" | "new";
	update(update: SessionUpdate): void;
	ask(request: RequestPermissionRequest): Promise<RequestPermissionResponse>;
	ready(session: { id: string; restored: boolean; images: boolean; options: Option[] }): void;
};

export class AcpSession {
	readonly #host: Host;
	#known: string | undefined;
	#pipe: Pipe | undefined;
	#connection: ClientConnection | undefined;
	#starting: Promise<ClientConnection> | undefined;
	#ready = false;
	#generation = 0;

	constructor(host: Host) {
		this.#host = host;
		this.#known = host.resume;
	}

	get connection() {
		return this.#ready ? this.#connection : undefined;
	}
	get stderr() {
		return this.#pipe?.stderr() ?? "";
	}

	connect(): Promise<ClientConnection> {
		if (this.#connection?.signal.aborted) this.close();
		const generation = this.#generation;
		this.#starting ??= this.#start(generation);
		return this.#starting;
	}

	async #start(generation: number): Promise<ClientConnection> {
		let timer: NodeJS.Timeout | undefined;
		try {
			const timeout = new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error("The coding agent did not start in time.")), 210_000);
			});
			return await Promise.race([this.#begin(generation), timeout]);
		} catch (error) {
			if (generation !== this.#generation) throw error;
			const message = wordsOf(error, this.stderr);
			this.close();
			throw new Error(message, { cause: error });
		} finally {
			clearTimeout(timer);
		}
	}

	close(): void {
		this.#generation++;
		this.#ready = false;
		this.#starting = undefined;
		this.#connection?.close();
		this.#connection = undefined;
		this.#pipe?.close();
		this.#pipe = undefined;
	}

	async #begin(generation: number): Promise<ClientConnection> {
		const host = this.#host;
		const pipe = await host.open();
		if (generation !== this.#generation) {
			pipe.close();
			throw new Error("The session was closed.");
		}
		this.#pipe = pipe;
		const active = (id: string) => this.#pipe === pipe && this.#ready && this.#known === id;
		const connection = client({ name: "pi-roam-acp" })
			.onNotification(methods.client.session.update, ({ params }) => {
				if (active(params.sessionId)) host.update(params.update);
			})
			.onRequest(methods.client.session.requestPermission, ({ params }) =>
				active(params.sessionId)
					? host.ask(params)
					: Promise.resolve<RequestPermissionResponse>({ outcome: { outcome: "cancelled" } }),
			)
			.connect(ndJsonStream(pipe.input, pipe.output));
		this.#connection = connection;
		void pipe.ended.catch(() => {}).then(() => connection.close());
		const { agentCapabilities } = await connection.agent.request(methods.agent.initialize, {
			protocolVersion: 1,

			clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
		});
		const session = await establish(connection, host, this.#known, agentCapabilities);
		connection.signal.throwIfAborted();
		this.#known = session.sessionId;
		this.#ready = true;
		host.ready({
			id: session.sessionId,
			restored: session.restored,
			images: agentCapabilities?.promptCapabilities?.image === true,
			options: optionsOf(session.configOptions),
		});
		return connection;
	}
}

export function sessionRequest(cwd: string, agent?: AgentName): NewSessionRequest {
	const request: NewSessionRequest = { cwd, mcpServers: [] };
	if (agent !== "claude") return request;
	return {
		...request,
		_meta: { claudeCode: { options: { allowDangerouslySkipPermissions: false } } },
		configOptions: [{ configId: "mode", value: "default" }],
	};
}

async function establish(
	connection: ClientConnection,
	host: Host,
	known: string | undefined,
	capabilities: AgentCapabilities | null | undefined,
) {
	const { agent } = connection;
	const at = sessionRequest(host.folder, host.agent);
	if (known !== undefined) {
		let reason = "The agent supports neither resume nor load.";
		for (const method of [
			capabilities?.sessionCapabilities?.resume != null ? methods.agent.session.resume : undefined,
			capabilities?.loadSession ? methods.agent.session.load : undefined,
		]) {
			if (!method) continue;
			try {
				const { configOptions } = await agent.request(method, { ...at, sessionId: known });
				return { sessionId: known, configOptions, restored: true };
			} catch (error) {
				connection.signal.throwIfAborted();
				reason = wordsOf(error, "");
			}
		}
		if (host.onRestoreFailure === "fail") throw new Error(`Could not restore ACP session ${known}: ${reason}`);
	}
	const { sessionId, configOptions } = await agent.request(methods.agent.session.new, at);
	return { sessionId, configOptions, restored: false };
}

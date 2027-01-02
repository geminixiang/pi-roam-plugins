import {
	client,
	type ClientConnection,
	type NewSessionRequest,
	PROTOCOL_VERSION,
	type AgentCapabilities,
	methods,
	ndJsonStream,
	type RequestPermissionRequest,
	type RequestPermissionResponse,
	type SessionUpdate,
} from "@agentclientprotocol/sdk/unstable";
import type { ClientServices } from "./client-services.ts";
import { sessionOptions, type SessionOption, wordsOf } from "./protocol-parse.ts";
import type { AgentName } from "./types.ts";

export type Pipe = {
	readonly input: WritableStream<Uint8Array>;
	readonly output: ReadableStream<Uint8Array>;
	stderr(): string;
	readonly ended: Promise<unknown>;
	close(): void;
};

type Host = {
	client?: (() => ClientServices) | undefined;
	prompting(): boolean;
	open(): Promise<Pipe>;
	folder: string;
	agent?: AgentName | undefined;
	resume?: string | undefined;
	onRestoreFailure: "fail" | "new";
	update(update: SessionUpdate): void;
	ask(request: RequestPermissionRequest): Promise<RequestPermissionResponse>;
	ready(session: { id: string; restored: boolean; images: boolean; options: SessionOption[] }): void;
};

export class AcpSession {
	readonly #host: Host;
	#known: string | undefined;
	#pipe: Pipe | undefined;
	#services: ClientServices | undefined;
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
		this.#services?.close();
		this.#services = undefined;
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
		const app = client({ name: "pi-roam-acp" })
			.onNotification(methods.client.session.update, ({ params }) => {
				if (active(params.sessionId)) host.update(params.update);
			})
			.onRequest(methods.client.session.requestPermission, ({ params }) =>
				active(params.sessionId)
					? host.ask(params)
					: Promise.resolve<RequestPermissionResponse>({ outcome: { outcome: "cancelled" } }),
			);
		const services = host.client?.();
		this.#services = services;
		if (services) {
			const access = (id: string) => {
				if (this.#services !== services || !active(id) || !host.prompting())
					throw new Error("No active ACP prompt for this session.");
				return services;
			};
			const { fs, terminal } = methods.client;
			app.onRequest(fs.readTextFile, ({ params, signal }) => access(params.sessionId).readTextFile(params, signal))
				.onRequest(fs.writeTextFile, ({ params, signal }) => access(params.sessionId).writeTextFile(params, signal))
				.onRequest(terminal.create, ({ params, signal }) => access(params.sessionId).createTerminal(params, signal))
				.onRequest(terminal.output, ({ params, signal }) => access(params.sessionId).terminalOutput(params, signal))
				.onRequest(terminal.kill, ({ params, signal }) => access(params.sessionId).killTerminal(params, signal))
				.onRequest(terminal.release, ({ params, signal }) =>
					access(params.sessionId).releaseTerminal(params, signal),
				)
				.onRequest(terminal.waitForExit, ({ params, signal }) =>
					access(params.sessionId).waitForTerminalExit(params, signal),
				);
		}
		const connection = app.connect(ndJsonStream(pipe.input, pipe.output));
		if (services)
			connection.signal.addEventListener(
				"abort",
				() => {
					if (this.#services === services) {
						services.close();
						this.#services = undefined;
					}
				},
				{ once: true },
			);
		this.#connection = connection;
		void pipe.ended.catch(() => {}).then(() => connection.close());
		const { protocolVersion, agentCapabilities } = await connection.agent.request(methods.agent.initialize, {
			protocolVersion: PROTOCOL_VERSION,
			clientCapabilities: { fs: { readTextFile: !!services, writeTextFile: !!services }, terminal: !!services },
		});
		if (protocolVersion !== PROTOCOL_VERSION)
			throw new Error(`Unsupported ACP protocol version ${protocolVersion}; expected ${PROTOCOL_VERSION}.`);
		const session = await establish(connection, host, this.#known, agentCapabilities);
		connection.signal.throwIfAborted();
		this.#known = session.sessionId;
		services?.bind(session.sessionId);
		this.#ready = true;
		host.ready({
			id: session.sessionId,
			restored: session.restored,
			images: agentCapabilities?.promptCapabilities?.image === true,
			options: session.options,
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
				const response = await agent.request(method, { ...at, sessionId: known });
				return { sessionId: known, options: sessionOptions(response), restored: true };
			} catch (error) {
				connection.signal.throwIfAborted();
				reason = wordsOf(error, "");
			}
		}
		if (host.onRestoreFailure === "fail") throw new Error(`Could not restore ACP session ${known}: ${reason}`);
	}
	const response = await agent.request(methods.agent.session.new, at);
	if (typeof response?.sessionId !== "string" || !response.sessionId)
		throw new Error("The ACP agent returned no session ID.");
	return { sessionId: response.sessionId, options: sessionOptions(response), restored: false };
}

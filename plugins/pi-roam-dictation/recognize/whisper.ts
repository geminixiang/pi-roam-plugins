import { type ChildProcess, spawn } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";

const FOLDERS = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"];
const IDLE_MS = 10 * 60_000;
const START_MS = 60_000;
const ANSWER_MS = 60_000;

const WHOLE_CONTEXT = 1_500;
const CONTEXT_PER_SECOND = 50;
const SHORT_SECONDS = 3;
const SPARE_SECONDS = 3;

export const contextFor = (seconds: number) =>
	seconds < SHORT_SECONDS
		? WHOLE_CONTEXT
		: Math.min(WHOLE_CONTEXT, Math.ceil((seconds + SPARE_SECONDS) * CONTEXT_PER_SECOND));

type Running = { readonly address: string; readonly process: ChildProcess };

export async function whisperProgram(): Promise<string | undefined> {
	const folders = [...(process.env.PATH ?? "").split(path.delimiter), ...FOLDERS].filter((folder) => folder !== "");
	for (const folder of folders) {
		const file = path.join(folder, "whisper-server");
		if (
			await access(file, constants.X_OK).then(
				() => true,
				() => false,
			)
		)
			return file;
	}
	return undefined;
}

export class Whisper {
	readonly #model: string;
	#running: Promise<Running> | undefined;
	#idle: NodeJS.Timeout | undefined;
	#busy = 0;

	constructor(model: string) {
		this.#model = model;
	}

	warm(): void {
		clearTimeout(this.#idle);
		(this.#running ??= this.#start()).catch(() => {});
		if (this.#busy === 0) this.#rest();
	}

	#rest(): void {
		clearTimeout(this.#idle);
		this.#idle = setTimeout(() => this.stop(), IDLE_MS).unref();
	}

	async transcribe(wav: Buffer, seconds: number, prompt: string): Promise<string> {
		clearTimeout(this.#idle);
		this.#busy++;
		try {
			const { address } = await (this.#running ??= this.#start());
			const form = new FormData();
			form.set("file", new Blob([new Uint8Array(wav)]), "speech.wav");
			form.set("response_format", "json");
			form.set("temperature", "0");
			form.set("audio_ctx", String(contextFor(seconds)));
			if (prompt !== "") form.set("prompt", prompt);
			const answer = await fetch(address, { method: "POST", body: form, signal: AbortSignal.timeout(ANSWER_MS) });
			const said: unknown = await answer.json();
			if (
				!answer.ok ||
				typeof said !== "object" ||
				said === null ||
				!("text" in said) ||
				typeof said.text !== "string"
			)
				throw new Error(`whisper-server answered ${answer.status}`);
			return said.text;
		} finally {
			this.#busy--;
			if (this.#busy === 0) this.#rest();
		}
	}

	stop(): void {
		clearTimeout(this.#idle);
		const running = this.#running;
		this.#running = undefined;
		void running?.then(
			({ process: child }) => child.kill(),
			() => {},
		);
	}

	async #start(): Promise<Running> {
		try {
			const program = await whisperProgram();
			if (program === undefined) throw new Error("whisper-server is not installed");
			const port = await freePort();
			const child = spawn(program, ["-m", this.#model, "-l", "zh", "--host", "127.0.0.1", "--port", String(port)], {
				stdio: "ignore",
			});
			const ended = new Promise<never>((_resolve, reject) => {
				child.once("error", reject);
				child.once("exit", (code) => reject(new Error(`whisper-server ended (${code})`)));
			});
			child.once("exit", () => {
				this.#running = undefined;
			});
			ended.catch(() => {});
			const home = `http://127.0.0.1:${port}/`;
			await Promise.race([ended, answers(home)]).catch((error: unknown) => {
				child.kill();
				throw error;
			});
			return { address: `${home}inference`, process: child };
		} catch (error) {
			this.#running = undefined;
			throw error;
		}
	}
}

async function answers(address: string): Promise<void> {
	const until = Date.now() + START_MS;
	while (Date.now() < until) {
		if (
			await fetch(address).then(
				({ ok }) => ok,
				() => false,
			)
		)
			return;
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	throw new Error("whisper-server did not start");
}

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			server.close(() =>
				typeof address === "object" && address !== null ? resolve(address.port) : reject(new Error("no free port")),
			);
		});
	});
}

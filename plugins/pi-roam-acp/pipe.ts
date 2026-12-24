// An agent's process on this very machine, as a `Pipe`.
import { spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import type { Pipe } from "./bridge.ts";

export function pipeTo(
	file: string,
	args: readonly string[],
	at: { readonly cwd: string; readonly env: Record<string, string> },
): Pipe {
	const child = spawn(file, [...args], { ...at, stdio: ["pipe", "pipe", "pipe"] });
	let stderr = "";
	child.stderr.on("data", (data: Buffer) => {
		stderr = (stderr + data.toString()).slice(-2_000);
	});
	child.stdin.on("error", () => {});
	const ended = new Promise((resolve) => {
		child.once("exit", resolve);
		child.once("error", (error) => {
			stderr ||= error.message;
			resolve(undefined);
		});
	});
	return {
		input: Writable.toWeb(child.stdin),
		// Cast: Node's stream type is the web's here but for its buffer's.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		output: Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
		stderr: () => stderr,
		ended,
		close: () => {
			if (child.exitCode !== null) return;
			child.kill("SIGTERM");
			setTimeout(() => child.exitCode === null && child.kill("SIGKILL"), 3_000).unref();
		},
	};
}

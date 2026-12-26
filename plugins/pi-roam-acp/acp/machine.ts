import type { MachineProcess, MachineProcessOptions } from "@earendil-works/pi-roam/v1/worker/environments";
import type { Pipe } from "./chat-client.ts";
import type { AgentName } from "./types.ts";
import { COMMANDS } from "./agents.ts";
import { AGENTS } from "./programs.ts";

export function commandOf(agent: AgentName): string[] {
	const { adapter } = AGENTS[agent];
	return [
		"/bin/sh",
		"-c",
		[
			'cd "$HOME" || exit 1',
			`p=$("\${SHELL:-/bin/sh}" -lic 'printf "\\n__PATH__%s\\n" "$PATH"' </dev/null 2>/dev/null | sed -n 's/^__PATH__//p' | tail -n 1)`,
			'export PATH="$PATH:${p:+$p:}$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"',
			'file=$(command -v "$1") || { echo "$1 is missing on the selected machine." >&2; exit 127; }',
			'if [ "$#" = 1 ]; then exec "$file" acp; fi',
			'export "$2=$file"',
			'exec npx --yes --ignore-scripts --prefer-offline "$3"',
		].join("\n"),
		"sh",
		COMMANDS[agent],
		...(adapter === undefined ? [] : [adapter.points, `${adapter.name}@${adapter.version}`]),
	];
}

export async function machinePipe(
	agent: AgentName,
	start: (options: MachineProcessOptions) => Promise<MachineProcess>,
): Promise<Pipe> {
	let stderr = "";
	let omitted = 0;
	let out: ReadableStreamDefaultController<Uint8Array> | undefined;
	const output = new ReadableStream<Uint8Array>({
		start: (controller) => {
			out = controller;
		},
	});
	const process = await start({
		argv: commandOf(agent),
		onStdout: (bytes) => {
			try {
				out?.enqueue(new Uint8Array(bytes));
			} catch {}
		},
		onStderr: (bytes) => {
			const all = stderr + Buffer.from(bytes).toString();
			omitted += Math.max(0, all.length - 2000);
			stderr = all.slice(-2000);
		},
	});
	return {
		input: new WritableStream({ write: (bytes) => process.write(bytes) }),
		output,
		stderr: () => (omitted ? `[${omitted} characters omitted] ${stderr}` : stderr),
		ended: process.exited.catch(() => undefined),
		close: () => process.close(),
	};
}

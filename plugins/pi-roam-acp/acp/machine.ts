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
	agent: AgentName | string[],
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
		argv: Array.isArray(agent) ? agent : commandOf(agent),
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

export function customCommand(program: { command: string; args: readonly string[] }, folder: string): string[] {
	if (
		!folder.startsWith("/") ||
		(!program.command.startsWith("/") && !/^[a-zA-Z0-9_][a-zA-Z0-9_.+-]*$/.test(program.command))
	)
		throw Error("Expected an absolute path or command name.");
	return [
		"/bin/sh",
		"-c",
		[
			'cd "$HOME" || exit 1',
			'p=$("${SHELL:-/bin/sh}" -lic \'printf "\\n__PATH__%s\\n" "$PATH"\' </dev/null 2>/dev/null | sed -n \'s/^__PATH__//p\' | tail -n 1)',
			'PATH=$(printf "%s" "$PATH:$p:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" | /usr/bin/awk -v RS=: \'/^\\//{printf "%s%s", sep, $0; sep=":"}\')',
			"export PATH",
			'file=$(command -v "$1") || { echo "ACP executable not found on This device." >&2; exit 127; }',
			'case "$file" in /*) ;; *) echo "Expected an executable file." >&2; exit 126;; esac',
			'cd "$2" || exit 1',
			"shift 2",
			'exec "$file" "$@"',
		].join("\n"),
		"sh",
		program.command,
		folder,
		...program.args,
	];
}

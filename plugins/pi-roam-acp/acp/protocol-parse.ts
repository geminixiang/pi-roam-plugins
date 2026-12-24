import type { SessionConfigOption, ToolCallContent, ToolCallUpdate } from "@agentclientprotocol/sdk/unstable";
import { startOf } from "./long-text.ts";
import type { FileChange, Option, ToolKind } from "./types.ts";

const TEXT_MAX = 200_000;

export function optionsOf(options: readonly SessionConfigOption[] | null | undefined): Option[] {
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

export function toolOf(kind: string): ToolKind {
	switch (kind) {
		case "read":
		case "search":
			return kind;
		case "edit":
		case "delete":
		case "move":
			return "edit";
		case "execute":
			return "run";
		default:
			return "other";
	}
}

export const textOf = (content: readonly ToolCallContent[]): string =>
	startOf(
		content
			.flatMap((part) => (part.type === "content" && part.content.type === "text" ? [part.content.text] : []))
			.join("\n"),
		TEXT_MAX,
	);

export const changesOf = (content: readonly ToolCallContent[]): FileChange[] =>
	content.flatMap((part) =>
		part.type === "diff" ? [{ path: part.path, before: part.oldText ?? "", after: part.newText }] : [],
	);

export function detailOf(call: ToolCallUpdate): string {
	const input = call.rawInput;
	if (typeof input === "object" && input !== null && "command" in input) {
		const { command } = input;
		if (typeof command === "string") return command;
		if (Array.isArray(command)) return command.join(" ");
	}
	return textOf(call.content ?? []);
}

export function wordsOf(error: unknown, stderr: string): string {
	const said = error instanceof Error ? error.message : String(error);
	const last = stderr.trim().split("\n").at(-1) ?? "";
	return /closed|EPIPE|ended/i.test(said) && last !== "" ? `The agent ended: ${last}` : said;
}

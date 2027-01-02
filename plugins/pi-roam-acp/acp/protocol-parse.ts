import { z } from "zod";
import type {
	SessionModeState,
	SessionConfigOption,
	ToolCallContent,
	ToolCallUpdate,
} from "@agentclientprotocol/sdk/unstable";
import { startOf } from "./long-text.ts";
import type { FileChange, Option, ToolKind } from "./types.ts";

const TEXT_MAX = 200_000;

type Setting = "model" | "mode" | "effort";
export type SessionOption = Option & { category?: string; classic?: boolean };

const aliases = {
	model: ["model", "modelid", "sessionmodel"],
	mode: ["mode", "modeid", "sessionmode", "permissionmode", "approvalmode"],
	effort: ["effort", "reasoningeffort", "thoughtlevel", "thinkinglevel"],
};

function matches(id: string, wanted: Setting) {
	return aliases[wanted].includes(id.toLowerCase().replaceAll(/[-_]/g, ""));
}

export function optionOf(options: readonly SessionOption[], wanted: Setting): SessionOption | undefined {
	return (
		options.find(({ category }) => category != null && matches(category, wanted)) ??
		options.find(
			({ id, category }) =>
				(!category || category === "model_config" || category.startsWith("_")) && matches(id, wanted),
		)
	);
}

export function optionsOf(
	options: readonly SessionConfigOption[] | null | undefined,
	previous: readonly SessionOption[] = [],
): SessionOption[] {
	const result: SessionOption[] = [];
	for (const option of options ?? []) {
		if (option.type !== "select") continue;
		result.push({
			id: option.id,
			...(option.category ? { category: option.category } : {}),
			name: option.name,
			value: option.currentValue,
			choices: option.options
				.flatMap((choice) => ("options" in choice ? choice.options : [choice]))
				.map(({ value, name }) => ({ value, name })),
		});
	}
	for (const option of previous) {
		if (option.classic && (option.id === "model" || option.id === "mode") && !optionOf(result, option.id))
			result.push(option);
	}
	return result;
}

const ClassicModels = z.object({
	currentModelId: z.string(),
	availableModels: z.array(z.object({ modelId: z.string(), name: z.string() })),
});

export function sessionOptions(session: {
	configOptions?: SessionConfigOption[] | null;
	modes?: SessionModeState | null;
}) {
	const result = optionsOf(session.configOptions);
	const { modes } = session;
	if (modes && !optionOf(result, "mode"))
		result.push({
			classic: true,
			id: "mode",
			name: "Mode",
			value: modes.currentModeId,
			choices: modes.availableModes.map(({ id, name }) => ({ value: id, name })),
		});
	if ("models" in session && !optionOf(result, "model")) {
		const models = ClassicModels.safeParse(session.models);
		if (models.success)
			result.push({
				classic: true,
				id: "model",
				name: "Model",
				value: models.data.currentModelId,
				choices: models.data.availableModels.map(({ modelId, name }) => ({ value: modelId, name })),
			});
	}
	return result;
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
	if (typeof error === "object" && error !== null && "code" in error && error.code === -32000)
		return "The ACP agent requires authentication. Sign in with its CLI on the selected machine, then retry.";
	const said = error instanceof Error ? error.message : String(error);
	const last = stderr.trim().split("\n").at(-1) ?? "";
	return /closed|EPIPE|ended/i.test(said) && last !== "" ? `The agent ended: ${last}` : said;
}

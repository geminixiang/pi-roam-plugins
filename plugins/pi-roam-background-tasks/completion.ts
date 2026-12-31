import type { Task } from "./contract.ts";
import { background } from "./plugin.ts";

export const Completion = background.entry<{ label: string; status: string }>("completion");

export function completion(task: Task) {
	const { id, status, exitCode } = task;
	const label = task.label.trim();
	return {
		requestId: `background:${id}:exit`,
		entry: { kind: Completion.kind, data: { label: label === "Bash" ? "" : label, status } },
		text: `Background task ${id}: ${status}${exitCode === null ? "" : `, exit ${exitCode}`}.`,
	};
}

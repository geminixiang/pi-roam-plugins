// A transcript's items as the page stands them: a message or an answer as its own row, the thoughts and tool calls
// between two of them as one run, a line a reader opens.
import type { Item, ToolKind } from "./contract.ts";

export type Row =
	| { readonly kind: "one"; readonly item: Item }
	| { readonly kind: "run"; readonly steps: readonly Item[] };

export const isStep = ({ kind }: Item): boolean => kind === "tool" || kind === "thought";

/** `items` as rows. An item keeps its row's key (its first `seq`) while more come after it. */
export function rowsOf(items: readonly Item[]): readonly Row[] {
	const rows: Row[] = [];
	let steps: Item[] = [];
	for (const item of items) {
		if (!isStep(item)) {
			steps = [];
			rows.push({ kind: "one", item });
			continue;
		}
		if (steps.length === 0) rows.push({ kind: "run", steps });
		steps.push(item);
	}
	return rows;
}

/** How many calls of each kind a run made, in the order they first came. */
export function callsOf(steps: readonly Item[]): readonly (readonly [ToolKind, number])[] {
	const counts = new Map<ToolKind, number>();
	for (const { kind, tool = "other" } of steps) if (kind === "tool") counts.set(tool, (counts.get(tool) ?? 0) + 1);
	return [...counts];
}

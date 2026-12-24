import type { Item, ToolKind } from "../../contract.ts";

export type Row =
	| { readonly kind: "one"; readonly item: Item }
	| { readonly kind: "run"; readonly steps: readonly Item[] };

export const isStep = ({ kind }: Item): boolean => kind === "tool" || kind === "thought";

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

export function callsOf(steps: readonly Item[]): readonly (readonly [ToolKind, number])[] {
	const counts = new Map<ToolKind, number>();
	for (const { kind, tool = "other" } of steps) if (kind === "tool") counts.set(tool, (counts.get(tool) ?? 0) + 1);
	return [...counts];
}

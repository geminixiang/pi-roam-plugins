// What a change comes down to: the lines taken out and put in, without those both versions share around them.
import type { FileChange } from "./contract.ts";

export function differing({ before, after }: Pick<FileChange, "before" | "after">) {
	const a = before === "" ? [] : before.split("\n");
	const b = after === "" ? [] : after.split("\n");
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let end = 0;
	while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end++;
	return { removed: a.slice(start, a.length - end), added: b.slice(start, b.length - end) };
}

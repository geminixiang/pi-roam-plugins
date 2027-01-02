type Line = { speaker: "user" | "assistant"; text: string };
export function transcript() {
	const listeners = new Set<() => void>();
	const lines: Line[] = [];
	let published: readonly Line[] | undefined;
	return {
		append: (speaker: Line["speaker"], delta: string) => {
			const last = lines.at(-1);
			published = undefined;
			if (last?.speaker === speaker) lines[lines.length - 1] = { speaker, text: last.text + delta };
			else lines.push({ speaker, text: delta });
			for (const notify of listeners) notify();
		},
		snapshot: (): readonly Line[] => (published ??= lines.slice()),
		subscribe: (notify: () => void) => {
			listeners.add(notify);
			return () => {
				listeners.delete(notify);
			};
		},
	};
}

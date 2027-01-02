type Line = { speaker: "user" | "assistant" | "bridge"; text: string };
export function transcript() {
	const listeners = new Set<() => void>();
	const lines: Line[] = [];
	let published: readonly Line[] | undefined;
	const changed = () => {
		published = undefined;
		for (const notify of listeners) notify();
	};
	return {
		note: (text: string) => {
			lines.push({ speaker: "bridge", text });
			changed();
		},
		append: (speaker: Line["speaker"], delta: string) => {
			const last = lines.at(-1);

			if (last?.speaker === speaker) lines[lines.length - 1] = { speaker, text: last.text + delta };
			else lines.push({ speaker, text: delta });
			changed();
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

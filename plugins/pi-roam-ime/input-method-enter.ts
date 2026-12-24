const TAKEN_BY_INPUT_METHOD = 229;

export type Key = Pick<KeyboardEvent, "key" | "keyCode" | "isComposing">;

export const picksWord = ({ key, keyCode, isComposing }: Key): boolean =>
	key === "Enter" && keyCode === TAKEN_BY_INPUT_METHOD && !isComposing;

const onKeyDown = (event: KeyboardEvent) => {
	if (picksWord(event)) event.stopImmediatePropagation();
};

export function keepFromPage(page: Document): () => void {
	page.addEventListener("keydown", onKeyDown, { capture: true });
	return () => page.removeEventListener("keydown", onKeyDown, { capture: true });
}

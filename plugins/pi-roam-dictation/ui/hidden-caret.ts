export function releaseHiddenCaret(control: HTMLElement | null): void {
	const text = control?.closest("[data-composer]")?.querySelector('[contenteditable="true"]');
	const selection = document.getSelection();
	if (!text || !selection || text.contains(document.activeElement)) return;
	if (text.contains(selection.anchorNode)) selection.removeAllRanges();
}

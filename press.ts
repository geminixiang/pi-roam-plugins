// Press feedback for a finger, after pi-mobile's `press.ts`: the control under a touch is marked from the moment the
// finger lands (`data-mochi-pressed`), not when the browser decides it was a click, and stays marked long enough to be
// seen after a quick tap; a finger that moves (a scroll starting) takes the mark off at once. Released, the control
// carries `data-mochi-released` while it springs back. Only the marks: the page's own clicks stay the browser's (pi-mobile
// also makes the click itself; Pi Roam's controls, drags and links keep theirs). A mouse has hover and needs none.

/** What takes a press: a control, never a field one types in. */
const PRESSABLE =
	'button:not(:disabled), a[href], label, summary, [role="button"], [role="tab"], [role="menuitem"], [role="option"]';
const TYPED = 'input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable]';

/** How far a finger may move and still be pressing (pi-mobile's touch slop), in CSS pixels. */
const SLOP = 10;

/** How long a press shows at least, so a quick tap is seen. */
const SHOWN_MS = 120;

/** How long a released control keeps its mark: the spring's length in `look.css`. */
const RELEASED_MS = 460;

/** Up to this size a control presses in as a whole (it shrinks); a wider one (a row) only takes a shade. */
const SMALL = 96;

/** Marks presses under `root` until the answer is called. */
export function showPresses(root: Document): () => void {
	let pressed:
		| { readonly element: HTMLElement; readonly x: number; readonly y: number; readonly at: number }
		| undefined;
	const timers = new Set<ReturnType<typeof setTimeout>>();
	const later = (ms: number, run: () => void) => {
		const timer = setTimeout(() => {
			timers.delete(timer);
			run();
		}, ms);
		timers.add(timer);
	};
	const release = (element: HTMLElement, spring: boolean) => {
		element.removeAttribute("data-mochi-pressed");
		if (!spring) return;
		element.setAttribute("data-mochi-released", "");
		later(RELEASED_MS, () => {
			if (pressed?.element !== element) element.removeAttribute("data-mochi-released");
		});
	};
	const end = (keepMs: number, spring: boolean) => {
		if (pressed === undefined) return;
		const { element } = pressed;
		pressed = undefined;
		if (keepMs <= 0) release(element, spring);
		else
			later(keepMs, () => {
				if (pressed?.element !== element) release(element, spring);
			});
	};
	const down = (event: PointerEvent) => {
		end(0, false);
		if (event.pointerType === "mouse" || !event.isPrimary) return;
		const target = event.target instanceof Element ? event.target : null;
		const element = target !== null && target.closest(TYPED) === null ? target.closest(PRESSABLE) : null;
		if (!(element instanceof HTMLElement)) return;
		const box = element.getBoundingClientRect();
		element.removeAttribute("data-mochi-released");
		element.setAttribute("data-mochi-pressed", Math.max(box.width, box.height) <= SMALL ? "small" : "wide");
		pressed = { element, x: event.clientX, y: event.clientY, at: event.timeStamp };
	};
	const move = (event: PointerEvent) => {
		if (pressed !== undefined && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > SLOP)
			end(0, false);
	};
	const up = (event: PointerEvent) => {
		if (pressed !== undefined) end(pressed.at + SHOWN_MS - event.timeStamp, true);
	};
	const cancel = () => end(0, false);
	const options = { capture: true, passive: true } as const;
	root.addEventListener("pointerdown", down, options);
	root.addEventListener("pointermove", move, options);
	root.addEventListener("pointerup", up, options);
	root.addEventListener("pointercancel", cancel, options);
	return () => {
		root.removeEventListener("pointerdown", down, options);
		root.removeEventListener("pointermove", move, options);
		root.removeEventListener("pointerup", up, options);
		root.removeEventListener("pointercancel", cancel, options);
		for (const timer of timers) clearTimeout(timer);
		timers.clear();
		for (const element of root.querySelectorAll("[data-mochi-pressed], [data-mochi-released]")) {
			element.removeAttribute("data-mochi-pressed");
			element.removeAttribute("data-mochi-released");
		}
	};
}

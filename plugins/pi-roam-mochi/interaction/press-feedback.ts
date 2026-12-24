const PRESSABLE =
	'button:not(:disabled), a[href], label, summary, [role="button"], [role="tab"], [role="menuitem"], [role="option"]';
const TYPED =
	'input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable]:not([contenteditable="false"])';

const SLOP = 10;

const SHOWN_MS = 120;

const RELEASED_MS = 460;

const SMALL = 96;

export function showPresses(root: Document): () => void {
	let pressed:
		| {
				readonly pointerId: number;
				readonly element: HTMLElement;
				readonly x: number;
				readonly y: number;
				readonly at: number;
		  }
		| undefined;
	const holdTimers = new Set<ReturnType<typeof setTimeout>>();
	const releaseTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
	const clearReleaseTimer = (element: HTMLElement) => {
		const timer = releaseTimers.get(element);
		if (timer !== undefined) {
			clearTimeout(timer);
			releaseTimers.delete(element);
		}
	};
	const scheduleHold = (ms: number, run: () => void) => {
		const timer = setTimeout(() => {
			holdTimers.delete(timer);
			run();
		}, ms);
		holdTimers.add(timer);
	};
	const release = (element: HTMLElement, spring: boolean) => {
		element.removeAttribute("data-mochi-pressed");
		clearReleaseTimer(element);
		if (!spring) return;
		element.setAttribute("data-mochi-released", "");
		const timer = setTimeout(() => {
			releaseTimers.delete(element);
			if (pressed?.element !== element) element.removeAttribute("data-mochi-released");
		}, RELEASED_MS);
		releaseTimers.set(element, timer);
	};
	const end = (keepMs: number, spring: boolean) => {
		if (pressed === undefined) return;
		const { element } = pressed;
		pressed = undefined;
		if (keepMs <= 0) release(element, spring);
		else
			scheduleHold(keepMs, () => {
				if (pressed?.element !== element) release(element, spring);
			});
	};
	const down = (event: PointerEvent) => {
		if (event.pointerType === "mouse" || !event.isPrimary) return;
		end(0, false);
		const target = event.target instanceof Element ? event.target : null;
		const element = target !== null && target.closest(TYPED) === null ? target.closest(PRESSABLE) : null;
		if (!(element instanceof HTMLElement)) return;
		if (element.getAttribute("aria-disabled") === "true" || element.hasAttribute("data-disabled")) return;
		const box = element.getBoundingClientRect();
		clearReleaseTimer(element);
		element.removeAttribute("data-mochi-released");
		element.setAttribute("data-mochi-pressed", Math.max(box.width, box.height) <= SMALL ? "small" : "wide");
		pressed = { pointerId: event.pointerId, element, x: event.clientX, y: event.clientY, at: event.timeStamp };
	};
	const move = (event: PointerEvent) => {
		if (pressed === undefined || event.pointerId !== pressed.pointerId) return;
		if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > SLOP) end(0, false);
	};
	const up = (event: PointerEvent) => {
		if (pressed === undefined || event.pointerId !== pressed.pointerId) return;
		end(pressed.at + SHOWN_MS - event.timeStamp, true);
	};
	const cancel = (event: PointerEvent) => {
		if (pressed === undefined || event.pointerId !== pressed.pointerId) return;
		end(0, false);
	};
	const clearActive = () => end(0, false);
	const onVisibility = () => {
		if (root.hidden) end(0, false);
	};
	const options = { capture: true, passive: true } as const;
	root.addEventListener("pointerdown", down, options);
	root.addEventListener("pointermove", move, options);
	root.addEventListener("pointerup", up, options);
	root.addEventListener("pointercancel", cancel, options);
	root.addEventListener("dragstart", clearActive, options);
	root.addEventListener("visibilitychange", onVisibility);
	return () => {
		root.removeEventListener("pointerdown", down, options);
		root.removeEventListener("pointermove", move, options);
		root.removeEventListener("pointerup", up, options);
		root.removeEventListener("pointercancel", cancel, options);
		root.removeEventListener("dragstart", clearActive, options);
		root.removeEventListener("visibilitychange", onVisibility);
		for (const timer of holdTimers) clearTimeout(timer);
		holdTimers.clear();
		for (const timer of releaseTimers.values()) clearTimeout(timer);
		releaseTimers.clear();
		for (const element of root.querySelectorAll("[data-mochi-pressed], [data-mochi-released]")) {
			element.removeAttribute("data-mochi-pressed");
			element.removeAttribute("data-mochi-released");
		}
	};
}

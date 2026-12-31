import { useEffect, useState } from "react";

function pulse(duration: number, change: (active: boolean) => void) {
	let timer = 0;
	let until = 0;
	function expire() {
		const remaining = until - Date.now();
		if (remaining > 0) timer = window.setTimeout(expire, remaining);
		else {
			timer = 0;
			change(false);
		}
	}
	function touch() {
		until = Date.now() + duration;
		if (timer) return;
		change(true);
		timer = window.setTimeout(expire, duration);
	}
	return { touch, dispose: () => window.clearTimeout(timer) };
}

const note = '[data-transcript-answer="note"]';
const request = '[data-reveal-border][class*="_request_card_card"]';
function watchTranscript(root: HTMLElement, reply: () => void, wait: (waiting: boolean) => void) {
	const rows = root.querySelector("[data-transcript-scroller] [data-selectable]") ?? root;
	let latest: Element | undefined;
	const writing = new MutationObserver(() => {
		if (latest?.matches(note)) reply();
		else writing.disconnect();
	});
	function checkRequests() {
		wait(rows.querySelector(`[data-acp-permission="open"], ${request} button:enabled`) !== null);
	}
	const cards = new MutationObserver(checkRequests);
	function follow() {
		cards.disconnect();
		for (const card of rows.querySelectorAll(`${request}, [data-acp-permission]`)) {
			cards.observe(card, { childList: true, subtree: true, attributeFilter: ["data-acp-permission", "disabled"] });
		}
		checkRequests();
		const answers = rows.querySelectorAll(note);
		const next = answers[answers.length - 1];
		if (latest === next) return;
		writing.disconnect();
		latest = next;
		if (latest) writing.observe(latest, { childList: true, characterData: true, subtree: true });
	}
	const list = new MutationObserver(follow);
	list.observe(rows, { childList: true });
	follow();
	return () => {
		list.disconnect();
		cards.disconnect();
		writing.disconnect();
	};
}

export function useCues(root: HTMLElement, busy: boolean) {
	const [typing, setTyping] = useState(false);
	const [replying, setReplying] = useState(false);

	const [phase, setPhase] = useState<string>();
	const [waiting, setWaiting] = useState(false);
	const [background, setBackground] = useState(false);

	useEffect(() => {
		const dock = root.parentElement?.querySelector(
			":scope > [data-main-foot], :scope > :not([data-transcript]) [data-main-foot]",
		);
		const keys = pulse(1500, setTyping);
		const answer = pulse(1800, setReplying);
		const stop = watchTranscript(
			root,
			() => {
				if (busy) answer.touch();
			},
			setWaiting,
		);
		function input(event: Event) {
			if (!busy && event.target instanceof Element && event.target.closest("[data-composer]")) keys.touch();
		}
		function sync() {
			setPhase(dock?.querySelector<HTMLElement>("[data-dictation]")?.dataset.dictation);
			setBackground(
				!!dock?.querySelector(
					':is([data-background-bar], [data-activity-bar="acp"]) [data-working], [data-subagents-summary-state="running"]',
				),
			);
		}
		const controls = new MutationObserver(sync);
		if (dock) {
			dock.addEventListener("input", input);
			controls.observe(dock, {
				subtree: true,
				childList: true,
				attributeFilter: ["data-dictation", "data-working", "data-subagents-summary-state"],
			});
		}
		sync();
		return () => {
			dock?.removeEventListener("input", input);
			controls.disconnect();
			setTyping(false);
			setReplying(false);
			keys.dispose();
			answer.dispose();
			stop();
		};
	}, [root, busy]);
	const listening = phase === "starting" || phase === "listening" || phase === "hearing";
	return {
		typing,
		listening,
		transcribing: phase === "writing",
		background,
		waiting,
		replying,
	};
}

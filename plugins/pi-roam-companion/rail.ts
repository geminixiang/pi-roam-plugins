import { useEffect, useState } from "react";
const selector = "[data-coding-rail] a[data-coding-row]:not([hidden])";
const compactSelector = "[data-coding-compact-top]";
const row =
	"[data-coding-row], [data-transcript], [data-coding-strip], [data-coding-pinned-item], [data-coding-compact-top]";
function anchors() {
	const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(selector));
	const chats = Array.from(
		document.querySelectorAll<HTMLElement>("[data-coding-session] section[data-transcript]"),
	).flatMap((root) => {
		const session = root.closest<HTMLElement>("[data-coding-session]");
		const id = session?.dataset.codingSession;
		if (!id || root.closest("[data-coding-view]")) return [];
		const strip = root
			.closest("[data-coding-strip-form]")
			?.querySelector<HTMLElement>(":scope > [data-coding-strip]");
		return [{ id, root, anchor: strip ?? root }];
	});
	const compact = Array.from(document.querySelectorAll<HTMLElement>(compactSelector), (anchor) => ({
		anchor,
		pins: links.filter(
			(link) => anchor.closest("[data-coding-sidebar]")?.contains(link) && link.closest("[data-coding-pinned-item]"),
		),
	}));
	return { links, chats, compact };
}
function includesRow(node: Node) {
	return node instanceof Element && (node.matches(row) || node.querySelector(row) !== null);
}
export function useCompanionAnchors(enabled: boolean) {
	const [found, setFound] = useState<ReturnType<typeof anchors>>({ links: [], chats: [], compact: [] });
	useEffect(() => {
		if (!enabled) {
			const clear = requestAnimationFrame(() => setFound({ links: [], chats: [], compact: [] }));
			return () => cancelAnimationFrame(clear);
		}
		let frame = 0;
		function scan() {
			frame = 0;
			setFound(anchors());
		}
		const observer = new MutationObserver((records) => {
			if (frame) return;
			for (const change of records) {
				if (change.target instanceof Element && change.target.closest("[data-transcript-scroller]")) continue;
				if (
					change.type === "attributes"
						? !["aria-current", "hidden", "href"].includes(change.attributeName ?? "") ||
							(change.target instanceof Element && change.target.matches(row))
						: Array.from(change.addedNodes).some(includesRow) || Array.from(change.removedNodes).some(includesRow)
				) {
					frame = requestAnimationFrame(scan);
					break;
				}
			}
		});
		scan();
		observer.observe(document.body, {
			subtree: true,
			childList: true,
			attributeFilter: [
				"aria-current",
				"href",
				"data-coding-row",
				"hidden",
				"data-coding-session",
				"data-transcript",
			],
		});
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [enabled]);
	return found;
}

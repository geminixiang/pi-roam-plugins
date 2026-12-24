import { type RefObject, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./dictation.module.css";

type Place = { readonly left: number; readonly top: number; readonly width: number };

export function PreviewBubble({
	text,
	beside,
}: {
	readonly text: string;
	readonly beside: RefObject<HTMLElement | null>;
}) {
	const [place, setPlace] = useState<Place>();
	useLayoutEffect(() => {
		const field = beside.current?.closest("[data-composer]")?.querySelector("[data-composer-field]");
		if (!field) return undefined;
		const follow = () => {
			const { left, top, width } = field.getBoundingClientRect();
			setPlace((now) => (now?.left === left && now.top === top && now.width === width ? now : { left, top, width }));
		};
		follow();
		const resized = new ResizeObserver(follow);
		resized.observe(field);
		addEventListener("resize", follow);
		addEventListener("scroll", follow, true);
		return () => {
			resized.disconnect();
			removeEventListener("resize", follow);
			removeEventListener("scroll", follow, true);
		};
	}, [beside]);
	if (place === undefined) return null;
	return createPortal(
		<div
			className={styles.bubble}
			data-dictation-preview=""
			style={{ left: place.left, top: place.top, maxInlineSize: place.width }}
		>
			<span>{text}</span>
		</div>,
		document.body,
	);
}

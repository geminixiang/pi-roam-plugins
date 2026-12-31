import { useEffect, useRef, useState } from "react";
import { Avatar } from "./avatar.tsx";
import { animate, type Motion } from "./motion.ts";
import styles from "./companion.module.css";
const key = "geminixiang.companion.motion";
export function useMotion() {
	const [enabled, setEnabled] = useState(() => {
		try {
			return localStorage.getItem(key) !== "off";
		} catch {
			return true;
		}
	});
	const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
	useEffect(() => {
		const query = matchMedia("(prefers-reduced-motion: reduce)");
		const update = () => setReduced(query.matches);
		query.addEventListener("change", update);
		return () => query.removeEventListener("change", update);
	}, []);
	return {
		enabled: enabled && !reduced,
		reduced,
		change(value: boolean) {
			setEnabled(value);
			try {
				localStorage.setItem(key, value ? "on" : "off");
			} catch {
				return;
			}
		},
	};
}
export function Portrait({
	kind,
	motion,
	label,
	rail = false,
}: {
	kind: string;
	motion: Motion;
	label?: string;
	rail?: boolean;
}) {
	const [hello, greet] = useState(0);
	const pose = hello && motion === "sleep" ? "idle" : motion;
	useEffect(() => {
		if (!hello) return;
		const timer = setTimeout(() => greet(0), 1450);
		return () => clearTimeout(timer);
	}, [hello]);
	const ref = useRef<SVGSVGElement>(null);
	const previous = useRef(motion);

	useEffect(() => {
		if (!ref.current) return;
		const current = animate(ref.current, kind, pose, rail);
		if (hello) current.play();
		else if (previous.current === "sleep" && motion !== "sleep") current.wake();
		previous.current = motion;

		return () => {
			current.stop();
		};
	}, [kind, motion, pose, rail, hello]);
	const drawing = <Avatar kind={kind} size={rail ? 32 : 74} svgRef={ref} motion={pose} animate={!rail} />;
	return label ? (
		<button
			type="button"
			className={styles.greet}
			title={label}
			aria-label={label}
			onClick={() => greet((n) => n + 1)}
		>
			{drawing}
		</button>
	) : (
		drawing
	);
}

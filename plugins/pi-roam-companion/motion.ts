import { createEngine, type ActionId, type Frame } from "@meowsora/bloub-core";
import type { avatars } from "./contract.ts";

export const personalities: Record<(typeof avatars)[number], { tempo: number; gesture: ActionId }> = {
	sprout: { tempo: 0.95, gesture: "nod" },
	fox: { tempo: 1.05, gesture: "wink" },
	cat: { tempo: 0.89, gesture: "tilt" },
	bunny: { tempo: 1.08, gesture: "hop" },
	bear: { tempo: 0.82, gesture: "stretch" },
	puppy: { tempo: 1.12, gesture: "laugh" },
	panda: { tempo: 0.78, gesture: "peek" },
	penguin: { tempo: 0.91, gesture: "hop" },
	owl: { tempo: 0.86, gesture: "glance" },
	axolotl: { tempo: 1.02, gesture: "startle" },
};
export const signals = {
	idle: { state: "idle" },
	working: { state: "work" },
	thinking: { state: "think" },
	tools: { state: "work", action: "nod" },
	bash: { state: "work", action: "peek" },
	reading: { state: "think", action: "glance" },
	writing: { state: "work", action: "tilt" },
	searching: { state: "work", action: "glance" },
	compacting: { state: "think", action: "tilt" },
	replying: { state: "speak" },
	typing: { state: "listen", action: "glance" },
	listening: { state: "listen" },
	transcribing: { state: "think", action: "nod" },
	waiting: { state: "listen", action: "peek" },
	background: { state: "idle", action: "glance" },
	stopped: { state: "idle", action: "tilt" },
	unread: { state: "listen", action: "hop" },
	failed: { state: "idle", action: "shake" },
	sleep: { state: "sleep" },
} as const;
export type Motion = keyof typeof signals;
export function pose({ transform, eyes }: Frame, strength: number) {
	const { x, y, roll, scaleX, scaleY } = transform;
	const blend = (value: number) => 1 + (value - 1) * strength;
	const gaze = (eyes[0].x + eyes[1].x) * 6 * strength;
	return {
		body: `translate(${x * 42 * strength}%,${y * 42 * strength}%) rotate(${roll * strength}rad) scale(${blend(scaleX)},${blend(scaleY)})`,
		eyes: eyes.map((eye, i) => {
			const cx = i === 0 ? 21 : 43;
			const dx = cx + gaze,
				dy = 36 + (eye.y + 0.075) * 7 * strength;
			const width = blend(Math.max(0.8, Math.min(1.4, eye.width / 0.26)));
			const height = Math.max(0.12, Math.min(1.22, eye.height / 0.52));
			return `translate(${dx} ${dy}) scale(${width} ${height}) translate(${-cx} -36)`;
		}),
	};
}

export function animate(svg: SVGSVGElement, kind: string, motion: Motion, rail: boolean) {
	const eyes = svg.querySelectorAll("[data-eye]");
	const mouth = motion === "replying" ? svg.querySelector("[data-mouth]") : null;
	const { tempo, gesture } = personalities[kind as keyof typeof personalities] ?? personalities.sprout;
	const signal = signals[motion];
	const engine = createEngine({ state: signal.state });
	let nextSignal = 0;
	let time = 0,
		last = 0,
		frame = 0,
		visible = false;
	function tick(now: number) {
		frame = requestAnimationFrame(tick);
		if (now - last < (rail ? 80 : 32)) return;
		if (last) time += (Math.min(now - last, 120) * tempo) / 1000;
		last = now;
		if ("action" in signal && time >= nextSignal) {
			engine.play(signal.action, time);
			nextSignal = motion === "stopped" ? Infinity : time + (motion === "searching" ? 2.4 : 8);
		}
		if (mouth) {
			const level = Math.abs(Math.sin(time * 11) * Math.cos(time * 4));
			engine.setLevel(level);
			mouth.setAttribute("transform", `translate(0 42) scale(1 ${1 + level * 0.5}) translate(0 -42)`);
		}
		const next = pose(engine.sample(time, rail ? 32 : 74), rail ? 0.48 : 1);
		svg.style.transform = next.body;
		eyes.forEach((eye, i) => eye.setAttribute("transform", next.eyes[i]));
	}
	function sync() {
		cancelAnimationFrame(frame);
		last = 0;
		if (visible && !document.hidden) frame = requestAnimationFrame(tick);
	}
	const lifecycle = new AbortController();
	const observer = new IntersectionObserver(([entry]) => {
		if (lifecycle.signal.aborted) return;
		visible = entry.isIntersecting;
		sync();
	});
	observer.observe(svg);
	document.addEventListener("visibilitychange", sync, { signal: lifecycle.signal });
	return {
		play: () => engine.play(gesture, time),
		wake: () => engine.play("stretch", time),
		stop() {
			visible = false;
			observer.disconnect();
			lifecycle.abort();
			cancelAnimationFrame(frame);
			svg.style.removeProperty("transform");
			mouth?.removeAttribute("transform");
			eyes.forEach((eye) => eye.removeAttribute("transform"));
		},
	};
}

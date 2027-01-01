import { type Box3, Ray, Vector3 } from "three";

export type Direction = "forward" | "back" | "left" | "right";
export type Mode = "walk" | "place" | "orbit";
export type Pose = { position: Vector3; yaw: number; pitch: number };

const keys = new Map<string, Direction>([
	["KeyW", "forward"],
	["ArrowUp", "forward"],
	["KeyS", "back"],
	["ArrowDown", "back"],
	["KeyA", "left"],
	["ArrowLeft", "left"],
	["KeyD", "right"],
	["ArrowRight", "right"],
]);

export function movementKey(event: KeyboardEvent) {
	if (event.altKey || event.metaKey || event.ctrlKey) return undefined;
	return keys.get(event.code);
}

export function step(pose: Pose, directions: Set<Direction>, distance: number) {
	const right = Number(directions.has("right")) - Number(directions.has("left"));
	const back = Number(directions.has("back")) - Number(directions.has("forward"));
	const length = Math.hypot(right, back);
	if (!length) return;
	const x = (Math.cos(pose.yaw) * distance) / length;
	const z = (Math.sin(pose.yaw) * distance) / length;
	pose.position.x += right * x + back * z;
	pose.position.z += back * x - right * z;
}

export function turn(pose: Pose, dx: number, dy: number) {
	pose.yaw -= dx;
	pose.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pose.pitch - dy));
}

function heading(position: Vector3, obstacles: Box3[], unit: number) {
	const ray = new Ray(position);
	const hit = new Vector3();
	const count = 24;
	const angle = (2 * Math.PI) / count;
	const depths = Array.from({ length: count }, (_, i) => {
		ray.direction.set(-Math.sin(i * angle), 0, -Math.cos(i * angle));
		let depth = 7 / unit;
		for (const box of obstacles) if (ray.intersectBox(box, hit)) depth = Math.min(depth, hit.distanceTo(position));
		return depth;
	});
	const scores = depths.map((depth, i) => 2 * depth + depths[(i + count - 1) % count] + depths[(i + 1) % count]);
	return scores.indexOf(Math.max(...scores)) * angle;
}

export function startingPose(
	bounds: Box3,
	boxes: Box3[],
	floor: number,
	unit: number,
	height: number,
	supported: (point: Vector3) => boolean,
) {
	const eye = floor + height / unit;
	const obstacles = boxes.filter((box) => box.max.y > floor + 0.12 / unit && box.min.y < eye + 0.15 / unit);
	const center = bounds.getCenter(new Vector3());
	center.y = eye;
	const span = bounds.getSize(new Vector3());
	const candidates = [];
	for (let i = 1; i < 32; i++)
		for (let j = 1; j < 32; j++) {
			const position = new Vector3(bounds.min.x + (span.x * i) / 32, eye, bounds.min.z + (span.z * j) / 32);
			let clearance = Math.min(2 / unit, (span.x * Math.min(i, 32 - i)) / 32, (span.z * Math.min(j, 32 - j)) / 32);
			for (const box of obstacles) {
				const x = Math.max(0, box.min.x - position.x, position.x - box.max.x);
				const z = Math.max(0, box.min.z - position.z, position.z - box.max.z);
				clearance = Math.min(clearance, Math.sqrt(x * x + z * z));
				if (clearance === 0) break;
			}
			candidates.push({ position, score: clearance - 0.035 * position.distanceTo(center) });
		}
	candidates.sort((a, b) => b.score - a.score);
	const position = (candidates.find((candidate) => supported(candidate.position)) ?? candidates[0]).position;
	return { position, yaw: heading(position, obstacles, unit), pitch: 0 };
}

export function movement(canvas: HTMLCanvasElement, signal: AbortSignal, active: () => boolean, draw: () => void) {
	const pressed = new Map<string, Direction>();
	let pad: Direction | null = null;
	let last = 0;
	const options = { signal };
	function stop() {
		pressed.clear();
		pad = null;
		last = 0;
	}
	function start() {
		if (!last) last = performance.now();
		draw();
	}
	canvas.addEventListener(
		"keydown",
		(event) => {
			if (!active() || event.isComposing) return;
			const direction = movementKey(event);
			if (!direction) return;
			event.preventDefault();
			event.stopPropagation();
			pressed.set(event.code, direction);
			start();
		},
		options,
	);
	canvas.addEventListener(
		"keyup",
		(event) => {
			if (pressed.delete(event.code)) {
				event.preventDefault();
				event.stopPropagation();
			}
		},
		options,
	);
	canvas.addEventListener("blur", () => pressed.clear(), options);
	window.addEventListener("blur", stop, options);
	document.addEventListener("visibilitychange", stop, options);
	return {
		stop,
		move(this: void, direction: Direction | null) {
			if (!active()) return;
			pad = direction;
			if (pad) start();
		},
		advance(pose: Pose, unit: number, time: number) {
			if (!pad && !pressed.size) {
				last = 0;
				return;
			}
			const directions = new Set(pressed.values());
			if (pad) directions.add(pad);
			const seconds = Math.max(0, Math.min(0.08, (time - last) / 1000));
			last = time;
			step(pose, directions, (seconds * 1.65) / unit);
			draw();
		},
	};
}

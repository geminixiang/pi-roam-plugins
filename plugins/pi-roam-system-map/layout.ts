import type { Spec } from "./contract.ts";
export const W = 194;
export const H = 100;
export type Point = { x: number; y: number };
export function layout(spec: Spec, vertical = false) {
	const levels = new Map<string, number>();
	const pending = new Set(spec.nodes.map((n) => n.id));
	while (pending.size) {
		const ready = [...pending].filter((id) => spec.edges.every((edge) => edge.to !== id || !pending.has(edge.from)));
		if (!ready.length) {
			const first = pending.values().next().value;
			if (first === undefined) break;
			ready.push(first);
		}
		for (const id of ready) {
			const parents = spec.edges.filter((e) => e.to === id).map((e) => levels.get(e.from) ?? -1);
			levels.set(id, 1 + Math.max(-1, ...parents));
			pending.delete(id);
		}
	}
	for (const n of spec.nodes) {
		if (spec.edges.some((e) => e.to === n.id)) continue;
		const targets = spec.edges.filter((e) => e.from === n.id).map((e) => levels.get(e.to) ?? 0);
		if (targets.length) levels.set(n.id, Math.max(0, Math.min(...targets) - 1));
	}
	const columns = Map.groupBy(spec.nodes, (n) => levels.get(n.id) ?? 0);
	const height = Math.max(...Array.from(columns.values(), (ns) => ns.length)) * (H + 34) + 40;
	const points = new Map<string, Point>();
	if (vertical) {
		const width = Math.max(...Array.from(columns.values(), (ns) => ns.length)) * (W + 18) + 26;
		for (const [level, nodes] of columns)
			nodes.forEach((n, i) =>
				points.set(n.id, {
					x: width / 2 + (i - (nodes.length - 1) / 2) * (W + 18) - W / 2,
					y: 22 + level * (H + 48),
				}),
			);
		return { points, width, height: columns.size * (H + 48) + 4 };
	}
	for (const [level, nodes] of columns)
		nodes.forEach((n, i) =>
			points.set(n.id, {
				x: 38 + level * (W + 74),
				y: height / 2 + (i - (nodes.length - 1) / 2) * (H + 34) - H / 2,
			}),
		);
	return { points, width: columns.size * (W + 74) + 2, height };
}
export function curve(a: Point, b: Point, vertical = false) {
	if (vertical) {
		const x = a.x + W / 2,
			y = a.y + H,
			u = b.x + W / 2,
			v = b.y;
		const mid = (v + y) / 2;
		if (v > y) return `M${x} ${y} C${x} ${mid} ${u} ${mid} ${u} ${v - 5}`;
		const left = Math.min(a.x, b.x) - 11;
		return `M${x} ${y} Q${x} ${y + 14} ${x - 14} ${y + 14} H${left} V${v - 15} H${u - 10} Q${u} ${v - 15} ${u} ${v - 5}`;
	}

	const x = a.x + W,
		y = a.y + H / 2,
		v = b.y + H / 2;
	if (b.x > x) {
		const mid = (x + b.x) / 2;
		return `M${x} ${y} C${mid} ${y} ${mid} ${v} ${b.x - 5} ${v}`;
	}
	const top = Math.min(a.y, b.y) - 20;
	return `M${x} ${y} Q${x + 24} ${y} ${x + 24} ${top + 10} Q${x + 24} ${top} ${x + 12} ${top} H${b.x - 12} Q${b.x - 24} ${top} ${b.x - 24} ${top + 10} Q${b.x - 24} ${v} ${b.x - 5} ${v}`;
}
export function spark(values: number[]) {
	const scale = Math.max(...values.map(Math.abs), 1);
	const data = values.map((n) => n / scale);
	const low = Math.min(...data),
		high = Math.max(...data);
	return data
		.map(
			(n, i) =>
				`${12 + (i * 90) / Math.max(1, data.length - 1)},${high === low ? 78 : 89 - (21 * (n - low)) / (high - low)}`,
		)
		.join(" ");
}

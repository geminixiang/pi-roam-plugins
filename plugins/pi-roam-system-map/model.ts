import { checkValue, type Static } from "@earendil-works/pi-roam/v1";
import { Spec, type Snapshot, type Patch } from "./contract.ts";
export const starter: Spec = {
	title: "API → Database",
	nodes: [
		{ id: "api", name: "API" },
		{ id: "db", name: "Database" },
	],
	edges: [{ from: "api", to: "db" }],
};
function valid(value: unknown): value is Spec {
	return checkValue(Spec, value) === undefined;
}
export function validate(value: unknown): Spec {
	if (!valid(value)) throw Error("Invalid map. Check title, nodes, edges, status and paths.");
	if (new TextEncoder().encode(JSON.stringify(value)).length > 131072) throw Error("Map exceeds 128 KiB.");
	const { nodes, edges, paths = [], focus } = value;
	if (!value.title.trim() || !nodes.length || nodes.length > 64 || edges.length > 128 || paths.length > 32)
		throw Error("Give a title, 1–64 nodes, up to 128 edges and 32 paths.");
	const ids = new Set(nodes.map((n) => n.id));
	if (ids.size !== nodes.length || (focus !== undefined && !ids.has(focus)))
		throw Error("Duplicate node ID or unknown focus.");
	for (const n of nodes)
		if (!n.name.trim() || (n.values?.length ?? 0) > 120 || n.values?.some((v) => !Number.isFinite(v)))
			throw Error(`Check name and readings at ${n.id} (max 120 finite samples).`);
	const links = new Set<string>();
	for (const e of edges) {
		const link = e.from + ":" + e.to;
		if (!ids.has(e.from) || !ids.has(e.to) || links.has(link)) throw Error(`Invalid or repeated edge ${link}`);
		links.add(link);
	}
	for (const p of paths) {
		if (p.via.length < 2 || p.via.length > 128 || p.via.some((id, i) => i && !links.has(p.via[i - 1] + ":" + id)))
			throw Error(`Broken path: ${p.name}`);
	}
	if (new Set(paths.map((p) => p.name)).size !== paths.length) throw Error("Use unique path names.");
	return value;
}
export function change(current: Snapshot, patch: Static<typeof Patch>): Spec {
	const changes = new Map(patch.updates.map((u) => [u.node, u]));
	if (changes.size !== patch.updates.length) throw Error("Repeated node in update.");
	const nodes = current.spec.nodes.map((node) => {
		const update = changes.get(node.id);
		if (!update) return node;
		changes.delete(node.id);
		const { node: _id, value, ...fields } = update;
		return {
			...node,
			...fields,
			...(value === undefined ? {} : { values: [...(node.values ?? []), value].slice(-120) }),
		};
	});
	if (changes.size) throw Error("Unknown node in update.");
	const { focus, ...rest } = current.spec;
	const next = patch.focus ?? focus;
	return validate({ ...rest, nodes, ...(next ? { focus: next } : {}) });
}
export function replace(current: Snapshot, revision: number, spec: Spec, updated: number): Snapshot {
	if (current.revision !== revision) throw Error("The map changed. Reload before saving.");
	return { spec: validate(spec), revision: revision + 1, updated };
}

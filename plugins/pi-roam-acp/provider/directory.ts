import { arr, evolve, method, obj, oneOf, Server, str, type Static } from "@earendil-works/pi-roam/v1";
import { acpPlugin } from "../plugin.ts";

const fields = {
	id: str(),
	label: str(),
	version: str(),
	state: oneOf("installed", "install", "manual"),
	source: str(),
	url: str(),
};
export const AgentDirectoryV1 = acpPlugin.remote("directory", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { list: method(obj({}), arr(obj(fields))) },
});
const item = obj({ ...fields, key: str() });
export type Entry = Static<typeof item>;
const listing = obj({ status: oneOf("current", "cached", "offline"), entries: arr(item) });
export type Listing = Static<typeof listing>;
export const AgentDirectory = evolve(AgentDirectoryV1, (edit) =>
	edit.addMethod("installed", obj({}), arr(item)).addMethod("browse", obj({}), listing),
);
export function nextLabel(label: string, used: readonly string[]) {
	const names = new Set(used);
	let name = label;
	for (let n = 2; names.has(name); n++) name = `${label} ${n}`;
	return name;
}
export function selection(entry: Entry, label = entry.label) {
	return { label, command: `registry:${entry.id}`, args: [entry.key] };
}

export function combine(installed: Entry[], available: Listing): Listing {
	const present = new Set(installed.map((e) => e.id));
	return { status: available.status, entries: [...installed, ...available.entries.filter((e) => !present.has(e.id))] };
}

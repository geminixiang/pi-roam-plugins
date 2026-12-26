import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	str,
	num,
	type Static,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { systemMap } from "./plugin.ts";
import { messages } from "./messages.ts";
const key = str({ min: 1, max: 48, pattern: "^[a-zA-Z0-9_-]+$" });
const title = str({ min: 1, max: 80 });
const status = oneOf("unknown", "healthy", "busy", "warning", "offline");
const detail = str({ max: 240 });
const node = obj({
	id: key,
	name: title,
	detail: opt(detail),
	status: opt(status),
	unit: opt(str({ max: 16 })),
	values: opt(arr(num())),
	note: opt(detail),
});
export const Spec = obj({
	title,
	sample: opt(bool()),
	nodes: arr(node),
	edges: arr(obj({ from: key, to: key })),
	paths: opt(arr(obj({ name: title, via: arr(key) }))),
	focus: opt(key),
});
export type Spec = Static<typeof Spec>;
export type Service = Spec["nodes"][number];
export const Reading = obj({
	node: key,
	status: opt(status),
	detail: opt(detail),
	value: opt(num()),
	note: opt(detail),
});
export type Reading = Static<typeof Reading>;
export const Revision = int({ min: 1 });
export const Snapshot = obj({ spec: Spec, revision: Revision, updated: int() });
export type Snapshot = Static<typeof Snapshot>;
export const Patch = obj({ revision: Revision, updates: arr(Reading), focus: opt(str({ max: 48 })) });
export const MapView = systemMap.view("diagram");
export const MapKind = systemMap.thing("map", {
	version: 1,
	make: { atLeast: editor },
	input: Spec,
	state: { snapshot: Snapshot },
	methods: { write: method(obj({ spec: Spec, revision: Revision }), Revision), change: method(Patch, Revision) },
	ticks: {
		read: { label: messages.message("read"), gives: ["snapshot"], atLeast: viewer },
		edit: { label: messages.message("edit"), gives: ["read", "write", "change"], atLeast: editor },
	},
});
export type MapId = IdOf<typeof MapKind>;

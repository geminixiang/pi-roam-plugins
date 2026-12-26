import {
	arr,
	evolve,
	evolveTable,
	eq,
	type FacetHost,
	int,
	json,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Attention, defaultAttention } from "./attention.ts";
import { Brief, ReaderChoice, Digest } from "../contract.ts";
import { Memory } from "./continuity.ts";
import { inboxPlugin } from "../plugin.ts";

const Row = obj({ seq: int(), brief: Brief });
const Settings = obj({ reader: union([nul(), ReaderChoice]), session: union([nul(), SessionId]) });
const ONLY = "inbox";

export const BriefStoreV1 = inboxPlugin.local("brief-store", {
	version: 1,
	params: {},
	members: {
		briefs: queries(Row, { newest: obj({}) }),
		settings: queries(Settings, { all: obj({}) }),
		seqOf: method(obj({ url: str() }), obj({ seq: opt(int()) })),
		keep: method(Row),
		change: method(obj({ reader: opt(union([nul(), ReaderChoice])), session: opt(SessionId) })),
	},
});

const Baseline = obj({ scope: str(), entries: arr(str()), updatedAt: str() });
const Prior = obj({ baseline: Baseline, brief: Brief });
export const BriefStoreV2 = evolve(BriefStoreV1, (edit) =>
	edit
		.addMethod("previous", obj({ url: str() }), obj({ prior: opt(Prior) }))
		.addMethod("commit", obj({ seq: int(), brief: Brief, baseline: Baseline }), nul()),
);
const Snapshot = obj({ brief: Brief, memory: Memory });
const BriefStoreV3 = evolve(BriefStoreV2, (edit) =>
	edit
		.addMethod("recall", obj({ url: str() }), obj({ prior: opt(Snapshot) }))
		.addMethod("remember", obj({ seq: int(), brief: Brief, memory: Memory }), nul()),
);
export const BriefStore = evolve(BriefStoreV3, (edit) =>
	edit
		.addState("digest", arr(Digest))
		.addMethod("record", obj({ seq: int(), brief: Brief, memory: Memory, attention: opt(Attention) }), nul()),
);
const Snapshots = inboxPlugin.table("snapshots", {
	version: 1,
	columns: { url: str(), snapshot: json(Snapshot, { version: 1 }) },
	key: ["url"],
});
const Baselines = inboxPlugin.table("baselines", {
	version: 1,
	columns: { url: str(), baseline: json(Baseline, { version: 1 }) },
	key: ["url"],
});
const BriefsV1 = inboxPlugin.table("briefs", {
	version: 1,
	columns: { url: str(), seq: int(), brief: json(Brief, { version: 1 }) },
	key: ["url"],
	indexes: { by_seq: ["seq"] },
});
const wrap = (brief: Brief): Digest => ({ brief, attention: defaultAttention(brief.turn) });
const Briefs = evolveTable(BriefsV1, (t) =>
	t.json("brief", json(Digest, { version: 2, migrate: (old) => wrap(old as Brief) })),
);
const SettingsTable = inboxPlugin.table("brief-settings", {
	version: 1,
	columns: { key: str(), settings: json(Settings, { version: 1 }) },
	key: ["key"],
});

export function serveBriefStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BriefStore, (_params, self) => {
		const briefs = self.table(Briefs);
		const snapshots = self.table(Snapshots);
		const baselines = self.table(Baselines);
		const settings = self.table(SettingsTable);
		const recent = self.query(
			briefs,
			query(Briefs).orderBy((row) => row.seq, "desc"),
			300,
		);
		return {
			digest: self.derive([recent], ([rows]) => rows.map((row) => row.brief)),
			record: ({ seq, brief, memory, attention }, ctx) =>
				self.tx(async (tx) => {
					const url = brief.url;
					const prior = await tx.get(briefs, { url });
					if ((prior?.seq ?? -1) >= seq) return null;
					tx.put(briefs, {
						url,
						seq,
						brief: { brief, attention: attention ?? prior?.brief.attention ?? defaultAttention(brief.turn) },
					});
					tx.put(snapshots, { url, snapshot: { brief, memory } });
					tx.delete(baselines, { url });
					return null;
				}, ctx),
			briefs: self.queries(
				briefs,
				{ map: ({ seq, brief }) => ({ seq, brief: brief.brief }), reads: ["seq", "brief"] },
				{ newest: (_args: Record<string, never>) => query(Briefs).orderBy((row) => row.seq, "desc") },
			),
			settings: self.queries(
				settings,
				{ map: ({ settings: kept }) => kept, reads: ["settings"] },
				{ all: (_args: Record<string, never>) => query(SettingsTable).where((row) => eq(row.key, ONLY)) },
			),
			seqOf: ({ url }, ctx) =>
				self.tx(async (tx) => {
					const seq = (await tx.get(briefs, { url }))?.seq;
					return seq === undefined ? {} : { seq };
				}, ctx),
			recall: ({ url }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(snapshots, { url });
					return found ? { prior: found.snapshot } : {};
				}, ctx),
			remember: ({ seq, brief, memory }, ctx) =>
				self.tx(async (tx) => {
					const url = brief.url;
					if (((await tx.get(briefs, { url }))?.seq ?? -1) >= seq) return null;
					tx.put(briefs, { url, seq, brief: wrap(brief) });
					tx.put(snapshots, { url, snapshot: { brief, memory } });
					tx.delete(baselines, { url });
					return null;
				}, ctx),
			previous: ({ url }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(baselines, { url });
					const row = await tx.get(briefs, { url });
					return found && row ? { prior: { baseline: found.baseline, brief: row.brief.brief } } : {};
				}, ctx),
			commit: ({ seq, brief, baseline }, ctx) =>
				self.tx(async (tx) => {
					const url = brief.url;
					if (((await tx.get(briefs, { url }))?.seq ?? -1) >= seq) return null;
					tx.put(briefs, { url, seq, brief: wrap(brief) });
					tx.put(baselines, { url, baseline });
					return null;
				}, ctx),
			keep: ({ seq, brief }, ctx) =>
				self.tx(async (tx) => {
					if (((await tx.get(briefs, { url: brief.url }))?.seq ?? -1) >= seq) return null;
					tx.delete(baselines, { url: brief.url });
					tx.put(briefs, { url: brief.url, seq, brief: wrap(brief) });
					return null;
				}, ctx),
			change: ({ reader, session }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(settings, { key: ONLY }))?.settings ?? { reader: null, session: null };
					tx.put(settings, {
						key: ONLY,
						settings: { reader: reader === undefined ? now.reader : reader, session: session ?? now.session },
					});
					return null;
				}, ctx),
		};
	});
}

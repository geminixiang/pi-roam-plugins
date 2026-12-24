import {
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
import { Brief, ReaderChoice } from "../contract.ts";
import { inboxPlugin } from "../plugin.ts";

const Row = obj({ seq: int(), brief: Brief });
const Settings = obj({ reader: union([nul(), ReaderChoice]), session: union([nul(), SessionId]) });
const ONLY = "inbox";

export const BriefStore = inboxPlugin.local("brief-store", {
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

const Briefs = inboxPlugin.table("briefs", {
	version: 1,
	columns: { url: str(), seq: int(), brief: json(Brief, { version: 1 }) },
	key: ["url"],
	indexes: { by_seq: ["seq"] },
});
const SettingsTable = inboxPlugin.table("brief-settings", {
	version: 1,
	columns: { key: str(), settings: json(Settings, { version: 1 }) },
	key: ["key"],
});

export function serveBriefStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BriefStore, (_params, self) => {
		const briefs = self.table(Briefs);
		const settings = self.table(SettingsTable);
		return {
			briefs: self.queries(
				briefs,
				{ map: ({ seq, brief }) => ({ seq, brief }), reads: ["seq", "brief"] },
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
			keep: ({ seq, brief }, ctx) =>
				self.tx(async (tx) => {
					tx.put(briefs, { url: brief.url, seq, brief });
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

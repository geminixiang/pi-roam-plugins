import {
	arr,
	type FacetHost,
	int,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { inboxPlugin } from "../plugin.ts";

const Row = obj({ seq: int(), event: str() });

export const EventStore = inboxPlugin.local("event-store", {
	version: 1,
	params: {},
	members: {
		events: queries(Row, { newest: obj({}) }),
		keep: method(obj({ rows: arr(Row) })),
	},
});

const Events = inboxPlugin.table("events", { version: 1, columns: { seq: int(), event: str() }, key: ["seq"] });

export function serveEventStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(EventStore, (_params, self) => {
		const events = self.table(Events);
		return {
			events: self.queries(
				events,
				{ map: (row) => row, reads: ["seq", "event"] },
				{ newest: (_args: Record<string, never>) => query(Events).orderBy((row) => row.seq, "desc") },
			),
			keep: ({ rows }, ctx) =>
				self.tx(async (tx) => {
					for (const row of rows) tx.put(events, row);
					return null;
				}, ctx),
		};
	});
}

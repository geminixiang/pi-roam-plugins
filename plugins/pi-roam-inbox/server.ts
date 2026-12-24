import { defineFacet, invalid, uuidv7 } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { InboxKind, type Item } from "./contract.ts";
import { isCloudEvent } from "./events/cloud-event.ts";
import { Collector, serveCollector } from "./events/collector.ts";
import { publish } from "./events/mgrd.ts";
import { EventStore, serveEventStore } from "./events/store.ts";
import { summaryOf } from "./events/summary.ts";

const SHOWN = 100;

export default defineFacet((host) => {
	serveEventStore(host);
	serveCollector(host);
	thingServer(host, InboxKind, {
		implement: ({ self }) => {
			const collector = self.get(Collector, {});
			const store = self.get(EventStore, {});
			return {
				items: () =>
					self.derive([self.liveQuery(store.events.newest, {}, { first: SHOWN })], ([{ rows }]) =>
						rows.flatMap(({ seq, event }): Item[] => {
							const kept: unknown = JSON.parse(event);
							return isCloudEvent(kept) ? [summaryOf(seq, kept)] : [];
						}),
					),
				link: () => self.derive([collector.link], ([link]) => link),
				addNote: async ({ title }, ctx) => {
					const said = title.trim();
					if (said === "") throw invalid("args", "Say what there is to do.");
					await publish(
						{
							specversion: "1.0",
							source: "pi-roam",
							id: uuidv7(),
							type: "pi-roam.note.added",
							time: new Date().toISOString(),
							data: { title: said },
						},
						ctx.abortSignal,
					);
					return null;
				},
			};
		},
	});
});

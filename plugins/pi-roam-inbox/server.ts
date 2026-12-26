import { defineFacet, invalid, uuidv7 } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { Briefer, serveBriefer } from "./brief/briefer.ts";
import { BriefStore, serveBriefStore } from "./brief/store.ts";
import { InboxKind, type Item } from "./contract.ts";
import { isCloudEvent } from "./events/cloud-event.ts";
import { Collector, serveCollector } from "./events/collector.ts";
import { publish } from "./events/mgrd.ts";
import { EventStore, serveEventStore } from "./events/store.ts";
import { summaryOf } from "./events/summary.ts";

const SHOWN = 100;
const BRIEFS_SHOWN = 300;

export default defineFacet((host) => {
	serveEventStore(host);
	serveCollector(host);
	serveBriefStore(host);
	serveBriefer(host);
	thingServer(host, InboxKind, {
		implement: ({ self }) => {
			const collector = self.get(Collector, {});
			const store = self.get(EventStore, {});
			const briefs = self.get(BriefStore, {});
			const briefer = self.get(Briefer, {});
			return {
				items: () =>
					self.derive([self.liveQuery(store.events.newest, {}, { first: SHOWN })], ([{ rows }]) =>
						rows.flatMap(({ seq, event }): Item[] => {
							const kept: unknown = JSON.parse(event);
							return isCloudEvent(kept) ? [summaryOf(seq, kept)] : [];
						}),
					),
				link: () => self.derive([collector.link], ([link]) => link),
				digest: () => self.derive([briefs.digest], ([items]) => items),
				briefs: () =>
					self.derive([self.liveQuery(briefs.briefs.newest, {}, { first: BRIEFS_SHOWN })], ([{ rows }]) =>
						rows.map(({ brief }) => brief),
					),
				waiting: () => self.derive([briefer.waiting], ([count]) => count),
				reader: () =>
					self.derive(
						[self.liveQuery(briefs.settings.all, {}, { first: 1 })],
						([{ rows }]) => rows[0]?.reader ?? null,
					),
				setReader: ({ reader }, ctx) => briefs.change({ reader }, ctx),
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

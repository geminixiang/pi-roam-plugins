import { type Context, contribute, type FacetHost, type PiRoamPrincipal, sleep } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Link } from "../contract.ts";
import { inboxPlugin } from "../plugin.ts";
import { acknowledge, pull, subscribe, subscriptionOf } from "./mgrd.ts";
import { EventStore } from "./store.ts";

const RETRY_MS = 10_000;
const BATCH = 200;

export const Collector = inboxPlugin.local("collector", { version: 1, params: {}, members: { link: Link } });

export function serveCollector(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Collector, (_params, self) => {
		const store = self.get(EventStore, {});
		const runtime = self.registry(ServerRuntime);
		const link = self.writable<Link>("connecting");
		const collect = async (ctx: Context) => {
			const signal = ctx.abortSignal;
			const subscription = subscriptionOf(runtime.value.dataDir);
			await subscribe(subscription, signal);
			link.set("connected");
			for (;;) {
				const deliveries = (await pull(subscription, signal)).slice(0, BATCH);
				const last = deliveries.at(-1);
				if (last === undefined) continue;
				await store.keep(
					{ rows: deliveries.map(({ seq, event }) => ({ seq, event: JSON.stringify(event) })) },
					ctx,
				);
				await acknowledge(subscription, last.seq, signal);
			}
		};
		self.onLive(async (ctx) => {
			for (;;) {
				try {
					await collect(ctx);
				} catch {
					ctx.abortSignal?.throwIfAborted();
					link.set("offline");
				}
				await sleep(RETRY_MS, ctx);
			}
		});
		return { link: self.derive([link], ([now]) => now) };
	});
	contribute(host, inboxPlugin.id("keeps-collecting"), (self) => {
		self.get(Collector, {});
	});
}

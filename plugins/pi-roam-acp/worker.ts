import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { AcpUsage, usageRows, type UsageRows } from "./provider/usage.ts";
import { SessionSpend, type Spend } from "@earendil-works/pi-roam/v1/sessions";
import { defineFacet, type Context, until } from "@earendil-works/pi-roam/v1";
import { serveAgentsHere } from "./provider/worker.ts";

export default defineFacet((host, self) => {
	host.serve(
		AcpUsage,
		({ session }, _principal, _admitted, part) => {
			const harness = part.registry(SessionHarness);
			const snapshot = async (ctx: Context) => {
				const current = harness.value;
				if (!current || current.closing) throw new Error("Session usage unavailable");
				return usageRows(await current.durable.usage(ctx));
			};
			const rows = part.writable<UsageRows>([]);
			const spend = part.get(SessionSpend, { session }).spend;
			part.onLive(async (ctx) => {
				if (!spend) return;
				let previous: Spend | null = null;
				for (;;) {
					previous = await until(spend, (value) => value !== null && value !== previous, ctx);
					try {
						const next = await snapshot(ctx);
						if (!ctx.abortSignal?.aborted) rows.set(next);
					} catch {
						ctx.abortSignal?.throwIfAborted();
						rows.set([]);
					}
				}
			});
			return { rows: () => part.derive([rows], ([value]) => value), snapshot: (_, ctx) => snapshot(ctx) };
		},
		{ admit: admitBySessionAccess(AcpUsage), accepts: { 1: {} } },
	);
	serveAgentsHere(host, self);
});

import { arr, evolve, method, num, obj, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import type { UsageState } from "@earendil-works/pi-roam/v1/worker";
import { acpPlugin } from "../plugin.ts";

const UsageRows = arr(
	obj({ model: str(), input: num(), output: num(), cacheRead: num(), cacheWrite: num(), usd: num() }),
);
export type UsageRows = Static<typeof UsageRows>;
export const AcpUsageV1 = acpPlugin.remote("usage", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { snapshot: method(obj({}), UsageRows) },
	ticks: { read: { gives: ["snapshot"] } },
});

export const AcpUsage = evolve(AcpUsageV1, (edit) =>
	edit.addState("rows", UsageRows).changeTick("read", { gives: ["snapshot", "rows"] }),
);

export function usageRows({ models }: UsageState): UsageRows {
	return Object.entries(models)
		.flatMap(([key, usage]) => {
			if (!key.startsWith("acp/")) return [];
			const { input, output, cacheRead, cacheWrite, cost } = usage;
			return [{ model: key.slice("acp/".length), input, output, cacheRead, cacheWrite, usd: cost.total }];
		})
		.toSorted((a, b) => a.model.localeCompare(b.model));
}

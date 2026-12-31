import { type FacetHost, forbidden, int, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { acpPlugin } from "../plugin.ts";
import { AcpSessionKind, RESTING } from "./contract.ts";
import { AcpStore, serveStore } from "./store.ts";

const ArchivedThrough = acpPlugin.thingValue(AcpSessionKind, "archived-through", {
	version: 1,
	schema: int(),
	empty: -1,
});

async function readOnly(): Promise<never> {
	throw forbidden("Standalone ACP sessions are read-only. Start a new agent in Subagents instead.");
}

export function serveLegacySessions(host: FacetHost<PiRoamPrincipal>): void {
	serveStore(host);
	thingServer(host, AcpSessionKind, {
		values: [ArchivedThrough],
		implement: ({ thing, self }) => {
			const archived = ArchivedThrough.at(self, thing);
			const store = self.get(AcpStore, {});
			const row = self.liveQuery(store.sessions.one, { session: thing }, { first: 1 });
			const recent = self.liveQuery(store.items.ofSession, { session: thing }, { first: 1 });
			const list = () => self.list("items", [[store.items.ofSession, { session: thing }]], { first: 60 });
			let items: ReturnType<typeof list> | undefined;
			const theItems = () => (items ??= list());
			return {
				activity: () =>
					self.derive([recent, archived.value], ([latest, through]) => {
						const last = latest.rows[0];
						return {
							state: last?.kind === "error" || last?.status === "failed" ? "failed" : "succeeded",
							at: last?.at ?? 0,
							archived: through >= (last?.seq ?? 0),
						};
					}),
				archiveActivity: async ({ archived: hide }, ctx) => {
					const through = hide ? (recent.value.rows[0]?.seq ?? 0) : -1;
					await archived.update(() => through, ctx);
					return null;
				},
				agent: () => self.derive([row], ([{ rows }]) => rows[0]?.agent ?? "claude"),
				folder: () => self.derive([row], ([{ rows }]) => rows[0]?.folder ?? ""),
				items: () => theItems().value,
				more: async (ctx) => {
					await theItems().more(ctx);
					return null;
				},
				live: () => self.derive([], () => RESTING),
				send: readOnly,
				stop: readOnly,
				answer: readOnly,
				setOption: readOnly,
				wake: readOnly,
			};
		},
		making: readOnly,
		deleted: async (thing, ctx) => {
			await (await ctx.get(AcpStore, {})).clear({ session: thing }, ctx);
		},
	});
}

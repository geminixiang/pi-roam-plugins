// What each coding agent in the model picker offered last and how it works here, on the server.
import {
	eq,
	evolveTable,
	type FacetHost,
	json,
	method,
	nul,
	num,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { type ModelInfo, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { ModelRows, modelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { AgentSetup, ALLOW_ALL, CodingAgentId } from "./agent-contract.ts";
import type { AgentName } from "./contract.ts";
import { acpPlugin } from "./plugin.ts";

const Of = { thing: CodingAgentId };
const Row = obj({ ...Of, setup: AgentSetup });

export const AgentStore = acpPlugin.local("agent-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(Row, { one: obj(Of) }),
		read: method(obj(Of), obj({ setup: opt(AgentSetup) })),
		put: method(Row),
		change: method(obj({ ...Of, mode: opt(str()), size: opt(obj({ model: str(), size: num() })) }), nul()),
		remove: method(obj(Of)),
	},
});

const AgentsV1 = acpPlugin.table("agents", {
	version: 1,
	columns: { thing: CodingAgentId, setup: json(AgentSetup, { version: 1 }) },
	key: ["thing"],
});

/** The mode each agent starts in by itself. */
const OWN_MODES: Readonly<Record<AgentName, string>> = { claude: "auto", codex: "agent", antigravity: "default" };

/** Version 2: an agent nobody chose a mode for allows everything, the default now; a mode a person chose stays. */
const Agents = evolveTable(AgentsV1, (t) =>
	t.json(
		"setup",
		json(AgentSetup, {
			version: 2,
			migrate: (old) => {
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- version 1's shape; Chord checks the result.
				const setup = old as AgentSetup;
				return setup.mode === OWN_MODES[setup.agent] ? { ...setup, mode: ALLOW_ALL } : setup;
			},
		}),
	),
);

/** Each agent's models as rows, for its provider's `models` list. */
export const AgentModels = acpPlugin.local("agent-models", { version: 1, params: Of, members: { rows: ModelRows } });

/** Agents say how much fits only once they work; until then, what all three take today. */
const SIZE = 1_000_000;
const FREE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

export const infosOf = ({ models, efforts }: AgentSetup): ModelInfo[] =>
	models.map(({ value, name, size }) => ({
		// Cast: a model of this provider's own.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		model: value as ModelId,
		name,
		reasoning: efforts.length > 0,
		contextWindow: size ?? SIZE,
		cost: FREE,
	}));

export function serveAgentStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AgentStore, (_params, self) => {
		const agents = self.table(Agents);
		return {
			rows: self.queries(
				agents,
				{ map: (row) => row, reads: ["thing", "setup"] },
				{ one: ({ thing }: { thing: CodingAgentId }) => query(Agents).where((row) => eq(row.thing, thing)) },
			),
			read: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					const setup = (await tx.get(agents, { thing }))?.setup;
					return setup === undefined ? {} : { setup };
				}, ctx),
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(agents, row);
					return null;
				}, ctx),
			change: ({ thing, mode, size }, ctx) =>
				self.tx(async (tx) => {
					const setup = (await tx.get(agents, { thing }))?.setup;
					if (setup === undefined) return null;
					if (size !== undefined && setup.models.some((one) => one.value === size.model && one.size === size.size))
						return null;
					const models =
						size === undefined
							? setup.models
							: setup.models.map((model) =>
									model.value === size.model ? { ...model, size: size.size } : model,
								);
					tx.put(agents, { thing, setup: { ...setup, models, ...(mode === undefined ? {} : { mode }) } });
					return null;
				}, ctx),
			remove: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(agents, { thing });
					return null;
				}, ctx),
		};
	});
	host.serve(AgentModels, ({ thing }, self) => {
		const row = self.liveQuery(self.get(AgentStore, {}).rows.one, { thing }, { first: 1 });
		return {
			rows: modelRows(
				self,
				self.derive([row], ([{ rows }]) => (rows[0] === undefined ? [] : infosOf(rows[0].setup))),
			),
		};
	});
}

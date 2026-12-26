import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { MapKind, Snapshot, type Spec } from "./contract.ts";
import { change, replace, starter, validate } from "./model.ts";
import { systemMap } from "./plugin.ts";
const state = systemMap.thingValue(MapKind, "diagram", {
	version: 1,
	schema: Snapshot,
	empty: { revision: 1, updated: 0, spec: starter },
});
function checked<T>(read: () => T) {
	try {
		return read();
	} catch (error) {
		throw invalid("args", error instanceof Error ? error.message : "Invalid system map");
	}
}
export default defineFacet((host) => {
	thingServer(host, MapKind, {
		values: [state],
		making: async ({ thing, input }, ctx) => {
			await state.start(thing, { revision: 1, updated: Date.now(), spec: checked(() => validate(input)) }, ctx);
		},
		implement: ({ thing, self }) => {
			const record = state.at(self, thing);

			return {
				snapshot: () => record.value,
				write: async ({ spec, revision }, ctx) => {
					await record.update(
						save(revision, () => spec),
						ctx,
					);
					return revision + 1;
				},
				change: async (patch, ctx) => {
					await record.update(
						save(patch.revision, (current) => change(current, patch)),
						ctx,
					);
					return patch.revision + 1;
				},
			};
		},
	});
});

const save = (revision: number, build: (current: Snapshot) => Spec) => {
	const now = Date.now();
	return (current: Snapshot) => checked(() => replace(current, revision, build(current), now));
};

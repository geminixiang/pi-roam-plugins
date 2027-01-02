import {
	arr,
	bool,
	EpochMs,
	type FacetHost,
	num,
	obj,
	opt,
	type PiRoamPrincipal,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { modelInfo, ModelRows, modelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { acpPlugin } from "../plugin.ts";
import { CustomAgentId, CustomAgentKind, Program } from "./custom.ts";
import { modelsOf } from "./effort.ts";

const Choice = obj({ value: str(), name: str() });
const Catalog = obj({
	models: arr(obj({ value: str(), name: str(), size: opt(num()) })),
	efforts: arr(Choice),
	images: bool(),
	modes: arr(Choice),
	askedAt: EpochMs,
});
export type Catalog = Static<typeof Catalog>;
const Setup = obj({ program: Program, mode: str(), catalog: Catalog });
export const CustomSetup = acpPlugin.thingValue(CustomAgentKind, "custom-setup", {
	version: 1,
	schema: obj({ setup: opt(Setup) }),
	empty: {},
});
export const CustomModels = acpPlugin.local("custom-models", {
	version: 1,
	params: { thing: CustomAgentId },
	members: { rows: ModelRows, catalog: obj({ current: opt(Catalog) }) },
});
export function customModelsOf(thing: CustomAgentId, catalog: Catalog) {
	return modelsOf({ ...catalog, agent: `custom-${thing}` });
}
export function serveCustomModels(host: FacetHost<PiRoamPrincipal>) {
	host.serve(CustomModels, ({ thing }, self) => {
		const { value } = CustomSetup.at(self, thing);
		return {
			catalog: self.derive([value], ([{ setup }]): { current?: Catalog } =>
				setup ? { current: setup.catalog } : {},
			),
			rows: modelRows(
				self,
				self.derive([value], ([{ setup }]) => (setup ? customModelsOf(thing, setup.catalog).map(modelInfo) : [])),
			),
		};
	});
}

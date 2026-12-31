import { serveAccounts } from "./account-server.ts";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { kind, names } from "./contract.ts";
import { matrix } from "./plugin.ts";
const state = matrix.thingValue(kind, "switches", switchesValue(names));
export default defineFacet((host) => {
	serveAccounts(host);
	serveToolSwitches(host, kind, names, state);
});

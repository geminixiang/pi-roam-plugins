import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { reusePlugin as reuse } from "./plugin.ts";
import { actions, ReuseTools } from "./contract.ts";
const switches = reuse.thingValue(ReuseTools, "switches", switchesValue(actions));
export default defineFacet((host) => serveToolSwitches(host, ReuseTools, actions, switches));

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SearchTools, searchSwitches } from "./contract.ts";
import { webSearch } from "./plugin.ts";

const SearchSwitches = webSearch.thingValue(SearchTools, "switches", switchesValue(searchSwitches));

export default defineFacet((host) => {
	serveToolSwitches(host, SearchTools, searchSwitches, SearchSwitches);
});

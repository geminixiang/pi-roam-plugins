import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { webSearch } from "./plugin.ts";

export const searchSwitches = ["search"] as const;
export const SearchTools = webSearch.thing("tools", toolSwitches(searchSwitches, "Web Search"));

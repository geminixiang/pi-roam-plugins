import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { reusePlugin } from "./plugin.ts";
export const actions = ["find"] as const;
export const ReuseTools = reusePlugin.thing("tools", toolSwitches(actions, "Subagent Reuse"));

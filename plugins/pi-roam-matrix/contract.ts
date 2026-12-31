import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { matrix } from "./plugin.ts";
export const names = ["rooms", "read", "poll"] as const;
export const kind = matrix.thing("tools", toolSwitches(names, "Matrix Reader"));
export { messages } from "./messages.ts";
export { Account, AccountKind } from "./account.ts";
export { Slack } from "./slack.ts";

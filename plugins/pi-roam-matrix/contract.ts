import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { matrix } from "./plugin.ts";
export const names = ["rooms", "read", "poll"] as const;
export const kind = matrix.thing("tools", toolSwitches(names, "Matrix Reader"));
export const messages = matrix.messages({
	en: {
		title: "Matrix Reader",
		note: "Only configured sessions and rooms. Message text may reach the session model.",
		hidden: "Matrix tools are hidden.",
		rooms: "List allowed rooms",
		read: "Read recent messages",
		poll: "Check new messages",
	},
});

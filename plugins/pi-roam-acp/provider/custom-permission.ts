import { arr, bool, obj, participant, str } from "@earendil-works/pi-roam/v1";
import { FileChange } from "../acp/types.ts";
import { messages } from "../i18n/messages.ts";
import { acpPlugin } from "../plugin.ts";
export const CustomPermissionRequest = acpPlugin.request("custom-permission", {
	version: 1,
	input: obj({
		agent: str(),
		title: str({ max: 2_000 }),
		detail: str({ max: 20_000 }),
		changes: arr(FileChange),
		answers: arr(obj({ id: str(), name: str(), allows: bool() })),
	}),
	answer: obj({ choice: str({ max: 200 }) }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,

	notice: false,
	title: messages.message("wantsTo"),
	describe: ({ title }) => title,
});

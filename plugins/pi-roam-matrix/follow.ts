import { admin, obj, str } from "@earendil-works/pi-roam/v1";
import { matrix } from "./plugin.ts";
import { Subscribe } from "./subscriptions.ts";

export const Follow = matrix.request("follow", {
	version: 1,
	input: obj({ filters: Subscribe, conversation: str() }),
	answer: obj({ room: str() }),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: admin },
	describe: ({ filters }) => `訂閱 ${filters.room}`,
	waiting: "等候擁有者確認聊天室與訂閱條件",
});

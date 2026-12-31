import { sessionOf } from "@earendil-works/pi-roam/v1";
import { markOf, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";

import { activity } from "./activity.ts";
import type { Picked } from "./choices.ts";
import { useCues } from "./cues.ts";
import type { Motion } from "./motion.ts";

const fields = ["main", "conversations"] as const;
export function useLiveMotion(root: HTMLElement, choice: Picked): Motion {
	const hold = useSessionAgent(sessionOf(choice.id), fields);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const run = data?.conversations.rows.find((row) => row.conversation === data.main)?.run;
	const cues = useCues(root, run?.kind === "busy");
	return activity(run, markOf(choice.row), cues);
}

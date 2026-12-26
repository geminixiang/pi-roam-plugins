import { oneOf, type Static } from "@earendil-works/pi-roam/v1";
import type { Brief } from "./brief.ts";
import type { Verified } from "./incremental.ts";
export const Attention = oneOf("act", "investigate", "track", "quiet");
export type Attention = Static<typeof Attention>;
export function defaultAttention(turn: Brief["turn"]): Attention {
	return ({ me: "act", others: "track", unclear: "investigate", done: "quiet" } as const)[turn];
}
export function attentionFor(
	thread: Verified,
	login: string,
	brief: Brief,
	signal: { attention: unknown; work: unknown; evidence: string },
	hasPromises: boolean,
): Attention {
	const same = (who: string) => who.toLowerCase() === login.toLowerCase();
	const direct = thread.state === "open" && thread.waitingForReviewFrom.some(same);
	if (direct && thread.draft === false) return "act";
	const assigned = thread.state === "open" && thread.assignees.some(same);
	const { attention, work, evidence } = signal;
	if (!["ongoing", "verified", "unknown"].includes(String(work))) return "investigate";
	const quoted =
		!!evidence.trim() &&
		(thread.body.includes(evidence) || thread.conversation.some((line) => line.said.includes(evidence)));
	if (evidence.trim() && !quoted) return "investigate";
	if (brief.turn === "me") return quoted || assigned ? "act" : "investigate";
	if (attention === "act" || attention === "investigate") return "investigate";
	if (attention === "track") return "track";
	if (attention !== "quiet" || direct || assigned || work === "ongoing" || brief.turn === "others")
		return "investigate";
	return hasPromises ? "track" : "quiet";
}

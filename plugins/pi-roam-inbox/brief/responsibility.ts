import { checkValue, obj, oneOf, str, type Static } from "@earendil-works/pi-roam/v1";
import type { Brief } from "./brief.ts";
import type { Verified } from "./incremental.ts";

const Decision = obj({
	event: oneOf("assigned", "claimed", "unchanged", "unowned", "accepted", "unclear"),
	owner: str(),
	evidence: str(),
	todo: str(),
	because: str(),
});
type Decision = Static<typeof Decision>;
function valid(value: unknown): value is Decision {
	return checkValue(Decision, value) === undefined;
}
export function decisionFrom(value: unknown) {
	if (!valid(value)) throw new Error("Invalid responsibility decision");
	return value;
}
export function resolveDecision(decision: Decision, thread: Verified, login: string, prior?: Brief): Brief {
	const same = (name: string) => name.toLowerCase() === login.toLowerCase();
	const requested = thread.state === "open" && thread.waitingForReviewFrom.some(same);
	if (requested && thread.draft === false)
		return {
			turn: "me",
			who: login,
			todo: "查看 PR 並回覆審查請求。",
			because: "GitHub 仍列您為審查者，且 PR 已不是草稿。",
		};
	const result = fromEvidence(decision, thread, login, prior);
	if (requested && thread.draft === true)
		return { ...result, because: `草稿仍列您為審查者，尚未進入正式審查。${result.because}` };
	if (thread.state === "open" && thread.assignees.some(same) && result.turn !== "me" && result.turn !== "done")
		return { ...result, because: `您仍在指派名單。${result.because}` };
	return result;
}
function fromEvidence(decision: Decision, thread: Verified, login: string, prior?: Brief): Brief {
	const { event, evidence, todo, because } = decision;
	const uncertain: Brief = { turn: "unclear", who: "", todo, because };
	if (event === "unclear" || event === "unowned") return uncertain;
	if (event === "unchanged") {
		if (!prior || prior.turn === "done" || thread.state !== "open") return uncertain;
		return { ...prior, because };
	}
	const last = thread.conversation.at(-1);
	const quoted = !!evidence.trim() && !!last?.said.includes(evidence);
	if (event === "accepted") {
		const terminal = thread.state === "merged" || (thread.state === "closed" && thread.stateReason === "completed");
		const receipt =
			quoted &&
			last?.by === thread.author &&
			thread.author !== "ghost" &&
			last.said.trim() === evidence.trim() &&
			!/^\s*>/m.test(evidence);
		return terminal || receipt
			? { turn: "done", who: "", todo, because }
			: { ...uncertain, todo: "核對交付證據", because: "目前缺少可核對的驗收紀錄。" };
	}
	const matches = evidence.trim() ? thread.conversation.filter((row) => row.said.includes(evidence)) : [];
	const speaker = prior ? (quoted ? last?.by : undefined) : matches.length === 1 ? matches[0]?.by : undefined;
	const owner = event === "claimed" ? speaker : decision.owner.trim().replace(/^@/, "");
	if (!owner || owner === "ghost" || !/^[-a-zA-Z0-9]+$/.test(owner)) return uncertain;
	const names = evidence.toLowerCase().split(/[^a-z0-9-]+/);
	const supported =
		event === "claimed"
			? !!speaker
			: ((quoted || (!prior && (matches.length > 0 || thread.body.includes(evidence)) && !!evidence.trim())) &&
					names.includes(owner.toLowerCase())) ||
				thread.assignees.some((name) => name.toLowerCase() === owner.toLowerCase());
	if (!supported) return { ...uncertain, because: "無法從來源核對負責人。" };
	return { turn: owner.toLowerCase() === login.toLowerCase() ? "me" : "others", who: owner, todo, because };
}

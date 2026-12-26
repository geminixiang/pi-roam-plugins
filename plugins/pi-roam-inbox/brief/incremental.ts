import { createHash } from "node:crypto";
import type { ReaderChoice } from "../contract.ts";
import type { Brief } from "./brief.ts";
import type { verifiedThread } from "./context.ts";

export type Verified = Awaited<ReturnType<typeof verifiedThread>>;
export type Baseline = { scope: string; entries: string[]; updatedAt: string };
export type Previous = { baseline: Baseline; brief: Brief };
export function digest(value: unknown) {
	const canonical = JSON.stringify(value, (_name, current: unknown) =>
		current !== null && typeof current === "object" && !Array.isArray(current)
			? Object.fromEntries(Object.entries(current).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
			: current,
	);
	return createHash("sha256").update(canonical).digest("hex");
}

export async function evaluateThread(
	thread: Verified,
	reader: ReaderChoice,
	login: string,
	prior: Previous | undefined,
	ask: (input: string) => Promise<Brief>,
) {
	const { conversation, history, body, checkedAt, updatedAt, ...current } = thread;
	const links = new Set<string>();
	for (const { link } of conversation) {
		if (!link) continue;
		if (links.has(link)) throw new Error("Duplicate GitHub entry; recheck pagination.");
		links.add(link);
	}
	const baseline = {
		scope: digest([login, reader.provider, reader.model, current, body, history]),
		entries: conversation.map(digest),
		updatedAt,
	};
	const full = async () => ({ baseline, brief: await ask(JSON.stringify(thread)) });
	if (!prior || prior.baseline.scope !== baseline.scope) return full();
	const old = prior.baseline.entries;
	if (old.some((value, index) => baseline.entries[index] !== value)) return full();
	if (old.length === baseline.entries.length)
		return updatedAt === prior.baseline.updatedAt ? { baseline, brief: prior.brief } : full();
	const added = conversation.slice(old.length);
	if (
		prior.brief.turn === "unclear" ||
		added.some((row) => row.review || /#(?:issuecomment-|discussion_r|pullrequestreview-)\d+|^>/m.test(row.said))
	)
		return full();
	const input = JSON.stringify({
		mode: "append",
		omittedEarlierEntries: old.length,
		previous: prior.brief,
		checkedAt,
		updatedAt,
		...current,
		conversation: added,
	});
	const whole = JSON.stringify(thread);
	if (input.length >= whole.length) return full();
	const brief = await ask(input);
	if (brief.turn === "unclear" || brief.turn === "done") return full();
	return { baseline, brief };
}

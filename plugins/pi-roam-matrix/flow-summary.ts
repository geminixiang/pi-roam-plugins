import { trusted } from "./scope.ts";
import type { RuleInfo } from "./agent-rules.ts";
import type { Queue, Rule } from "./routing.ts";
import type { Traffic } from "./flow.ts";
export type Activity = {
	received: number;
	bridged: number;
	paused: string[];
	sent: Map<string, number>;
	reviewed: Map<string, number>;
	failed: boolean;
};
export function activity(): Activity {
	return { received: 0, bridged: 0, paused: [], sent: new Map(), reviewed: new Map(), failed: false };
}
export function summarize(q: Queue, a: Activity): Traffic {
	const groups = Map.groupBy(q.rules, (r) => r.session);
	return {
		received: a.received,
		bridged: a.bridged,
		agents: Array.from(groups, ([session, rules]) => {
			const items = q.items.filter((d) => d.session === session);
			return {
				session,
				rules: rules.length,
				mentions: rules.filter((r) => r.mentioned).length,
				quiet: rules.filter((r) => r.mode === "pending").length,
				pending: items.length,
				failed: items.filter((d) => d.status === "failed").length,
				paused: rules.every((r) => a.paused.includes(r.id)),
				issue: rules.some((r) => warning(q, a, r)),
				sent: a.sent.get(session) ?? 0,
				reviewed: a.reviewed.get(session) ?? 0,
			};
		}),
	};
}

function warning(q: Queue, a: Activity, r: Rule) {
	return (
		a.failed || q.streams.some((s) => s.account === r.account && !!(s.error || s.gaps.length || s.encrypted.length))
	);
}
export function ruleInfo(q: Queue, a: Activity): RuleInfo[] {
	return q.rules.map((r) => {
		const items = q.items.filter((d) => d.session === r.session && d.rules.includes(r.id));
		return {
			id: r.id,
			session: r.session,
			room: r.room,
			trusted: trusted(r.grant),
			sender: r.sender ?? "",
			keyword: r.keyword ?? "",
			mention: !!r.mentioned,
			quiet: r.mode === "pending",
			paused: a.paused.includes(r.id),
			issue: warning(q, a, r),
			pending: items.length,
			failed: items.some((d) => d.status === "failed"),
		};
	});
}

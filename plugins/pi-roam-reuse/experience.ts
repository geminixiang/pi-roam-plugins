import { arr, bool, int, nul, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey, Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
const identity = {
	name: str(),
	conversation: ConversationKey,
	state: oneOf("working", "idle", "failed", "stopped"),
	archived: bool(),
	model: union([ModelChoice, nul()]),
	location: union([Location, nul()]),
};
export const Roster = obj({
	agents: arr(obj({ ...identity, tools: union([arr(str()), nul()]) })),
	tools: opt(arr(obj({ name: str(), about: str() }))),
});
export type Agent = Static<typeof Roster>["agents"][number];
export const Match = obj({
	...identity,
	taskHits: arr(str()),
	reportHits: arr(str()),
	nameHits: arr(str()),
	matchingTasks: int(),
	matchingReports: int(),
	assignments: int(),
	reports: int(),
	lastMatch: int(),
	ambiguous: bool(),
});
export type Match = Static<typeof Match>;
export function termsOf(query: string) {
	return [
		...new Set(
			query
				.normalize("NFKC")
				.toLowerCase()
				.match(/[\p{L}\p{N}]+/gu) ?? [],
		),
	];
}
export function experience(agent: Agent, terms: string[], ambiguous: boolean) {
	const { tools: _tools, ...profile } = agent;
	const result: Match = {
		...profile,
		matchingTasks: 0,
		matchingReports: 0,
		ambiguous,
		taskHits: [],
		reportHits: [],
		nameHits: [],
		assignments: 0,
		reports: 0,
		lastMatch: 0,
	};
	function match(text: string, field: "taskHits" | "reportHits" | "nameHits", entry: number) {
		const normalized = text.normalize("NFKC").toLowerCase();
		const words = new Set(termsOf(normalized));
		let hit = false;
		for (const term of terms) {
			if (!words.has(term) && !(/\p{Script=Han}/u.test(term) && normalized.includes(term))) continue;
			if (!result[field].includes(term)) result[field].push(term);
			hit = true;
			result.lastMatch = Math.max(result.lastMatch, entry);
		}
		if (hit && field === "taskHits") result.matchingTasks++;
		if (hit && field === "reportHits") result.matchingReports++;
	}
	match(agent.name, "nameHits", 0);
	return {
		result,
		task(text: string, id: number) {
			result.assignments++;
			match(text, "taskHits", id);
		},
		report(text: string, id: number) {
			result.reports++;
			match(text, "reportHits", id);
		},
	};
}
export function score(row: Match) {
	return (
		row.taskHits.length * 4 +
		row.reportHits.length * 2 +
		row.nameHits.length +
		Math.min(3, Math.min(row.matchingTasks, row.matchingReports))
	);
}
export function rank(rows: Match[]) {
	return rows
		.filter((row) => score(row) > 0)
		.toSorted(
			(a, b) =>
				Number(a.ambiguous) - Number(b.ambiguous) ||
				score(b) - score(a) ||
				Number(b.state === "idle") - Number(a.state === "idle") ||
				Number(a.archived) - Number(b.archived) ||
				b.lastMatch - a.lastMatch,
		);
}

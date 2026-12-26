import { isRecord } from "../events/cloud-event.ts";
import { readThread, threadPath, type ReadGitHub } from "./github-thread.ts";

const text = (value: unknown) => (typeof value === "string" ? value : "");
const field = (value: unknown, key: string) => (isRecord(value) ? text(value[key]) : "");
const events = new Set([
	"sub_issue_added",
	"sub_issue_removed",
	"closed",
	"reopened",
	"merged",
	"assigned",
	"unassigned",
	"review_requested",
	"review_request_removed",
	"review_dismissed",
	"ready_for_review",
	"convert_to_draft",
	"cross-referenced",
	"renamed",
	"head_ref_force_pushed",
	"marked_as_duplicate",
	"unmarked_as_duplicate",
	"transferred",
	"locked",
	"unlocked",
]);

function transition(item: unknown) {
	if (!isRecord(item) || !events.has(text(item.event))) return [];
	const sub = item.sub_issue;
	const repo = isRecord(sub) ? field(sub.repository, "html_url") : "";
	const child = repo && isRecord(sub) && typeof sub.number === "number" ? `${repo}/issues/${sub.number}` : "";
	const related = isRecord(item.source) ? item.source.issue : item.sub_issue;
	return [
		{
			event: text(item.event),
			at: text(item.created_at),
			by: field(item.actor, "login"),
			target:
				field(item.assignee, "login") ||
				field(item.requested_reviewer, "login") ||
				field(item.requested_team, "slug"),
			reference: field(related, "html_url") || child || text(item.commit_url),
			reason: text(item.state_reason) || field(item.dismissed_review, "dismissal_message"),
			previousTitle: field(item.rename, "from"),
		},
	];
}

async function issueAt(path: string, read: ReadGitHub) {
	const [issue] = await read(path);
	if (
		!isRecord(issue) ||
		!text(issue.updated_at) ||
		!["open", "closed"].includes(text(issue.state)) ||
		typeof issue.comments !== "number"
	)
		throw new Error("Incomplete GitHub issue metadata.");
	return issue;
}

export async function verifiedThread(url: string, read: ReadGitHub) {
	const address = threadPath(url);
	if (!address) throw new Error("Expected a github.com issue or pull request URL.");
	const { repo, number } = address;
	const path = `${repo}/issues/${number}`;
	for (let attempt = 0; attempt < 2; attempt++) {
		const before = await issueAt(path, read);
		const pull = address.pull || isRecord(before.pull_request);
		const source = `https://github.com/${repo.slice(6)}/${pull ? "pull" : "issues"}/${number}`;
		let comments = 0;
		let change: Readonly<Record<string, unknown>> | undefined;
		const fetch: ReadGitHub = async (key) => {
			if (key === path) return [before];
			const result = await read(key);
			if (key === `${path}/comments?per_page=100`) comments = result.length;
			if (key === `${repo}/pulls/${number}` && isRecord(result[0])) change = result[0];
			return result;
		};
		const [thread, timeline] = await Promise.all([readThread(source, fetch), read(`${path}/timeline?per_page=100`)]);
		if (!thread) throw new Error("Invalid canonical GitHub URL.");
		const after = await issueAt(path, read);
		if (
			before.updated_at !== after.updated_at ||
			before.state !== after.state ||
			comments !== after.comments ||
			before.comments !== after.comments
		)
			continue;
		if (
			pull &&
			(!change || change.state !== after.state || typeof change.merged !== "boolean" || !field(change.head, "sha"))
		)
			continue;
		return {
			...thread,
			checkedAt: new Date().toISOString(),
			updatedAt: text(after.updated_at),
			stateReason: after.state_reason ?? null,
			history: timeline.flatMap(transition),
			subIssues: after.sub_issues_summary ?? null,
			...(change ? { head: field(change.head, "sha"), draft: change.draft, mergedAt: change.merged_at } : {}),
		};
	}
	throw new Error("GitHub changed during the read or returned inconsistent data. Recheck before deciding.");
}

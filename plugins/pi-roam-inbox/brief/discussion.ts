import { isRecord } from "./record.ts";
import type { Discussion } from "../preview.ts";
import { readThread, threadPath, type ReadGitHub } from "./github-thread.ts";

export async function discussion(url: string, read: ReadGitHub): Promise<Discussion> {
	const path = threadPath(url);
	if (!path) throw new Error("Expected a GitHub issue or pull request.");
	const issuePath = `${path.repo}/issues/${path.number}`;
	const pullPath = `${path.repo}/pulls/${path.number}`;
	const issue = read(issuePath);
	const first = path.pull ? undefined : (await issue)[0];
	const source = isRecord(first) && isRecord(first.pull_request) ? url.replace(/\/issues\/(\d+)$/, "/pull/$1") : url;
	let draft = false;
	const thread = await readThread(source, async (key) => {
		if (key === issuePath) return issue;
		const rows = await read(key);
		if (key === pullPath && isRecord(rows[0])) draft = rows[0].draft === true;
		return rows;
	});
	if (!thread) throw new Error("No GitHub discussion.");
	const { title, author, body, state, conversation } = thread;
	return {
		url: source,
		title,
		author,
		body,
		state,
		draft,
		assignees: [...thread.assignees],
		reviewers: [...thread.waitingForReviewFrom],
		conversation: [...conversation],
	};
}

import { isRecord } from "../events/cloud-event.ts";

export type ReadGitHub = (path: string) => Promise<readonly unknown[]>;
export type Said = {
	readonly by: string;
	readonly at: string;
	readonly said: string;
	readonly link?: string;
	readonly editedAt?: string;
	readonly review?: string;
};
export type Thread = {
	readonly url: string;
	readonly title: string;
	readonly state: "open" | "closed" | "merged";
	readonly author: string;
	readonly assignees: readonly string[];
	readonly waitingForReviewFrom: readonly string[];
	readonly body: string;
	readonly conversation: readonly Said[];
};

const ADDRESS = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/(issues|pull)\/(\d+)(?:[/?#]|$)/;

export function threadPath(
	url: string,
): { readonly repo: string; readonly number: string; readonly pull: boolean } | undefined {
	const [, owner, name, kind, number] = ADDRESS.exec(url) ?? [];
	if (
		owner === undefined ||
		name === undefined ||
		number === undefined ||
		/^\.{1,2}$/.test(owner) ||
		/^\.{1,2}$/.test(name)
	)
		return undefined;
	return { repo: `repos/${owner}/${name}`, number, pull: kind === "pull" };
}

export async function readThread(url: string, read: ReadGitHub): Promise<Thread | undefined> {
	const at = threadPath(url);
	if (at === undefined) return undefined;
	const { repo, number, pull } = at;
	const [[issue], comments, [change], reviews, remarks] = await Promise.all([
		read(`${repo}/issues/${number}`),
		read(`${repo}/issues/${number}/comments?per_page=100`),
		pull ? read(`${repo}/pulls/${number}`) : [],
		pull ? read(`${repo}/pulls/${number}/reviews?per_page=100`) : [],
		pull ? read(`${repo}/pulls/${number}/comments?per_page=100`) : [],
	]);
	if (!isRecord(issue)) throw new Error(`GitHub answered no issue for ${url}`);
	const merged = isRecord(change) && change.merged === true;
	return {
		url,
		title: text(issue.title),
		state: merged ? "merged" : issue.state === "open" ? "open" : "closed",
		author: login(issue.user),
		assignees: logins(issue.assignees),
		waitingForReviewFrom: isRecord(change)
			? [...logins(change.requested_reviewers), ...teams(change.requested_teams)]
			: [],
		body: text(issue.body),
		conversation: [...comments, ...reviews, ...remarks].flatMap(saidIn).toSorted((a, b) => a.at.localeCompare(b.at)),
	};
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const login = (user: unknown) => (isRecord(user) ? text(user.login) : "") || "ghost";
const logins = (users: unknown) => (Array.isArray(users) ? users.map(login) : []);
const teams = (list: unknown) =>
	Array.isArray(list) ? list.filter(isRecord).map(({ slug }) => `team ${text(slug)}`) : [];

function saidIn(entry: unknown): Said[] {
	if (!isRecord(entry)) return [];
	const review = text(entry.state);
	const said = text(entry.body);
	if (said === "" && review === "") return [];
	return [
		{
			by: login(entry.user),
			...(text(entry.html_url) ? { link: text(entry.html_url) } : {}),
			...(text(entry.updated_at) && entry.updated_at !== entry.created_at
				? { editedAt: text(entry.updated_at) }
				: {}),
			at: text(entry.submitted_at) || text(entry.created_at),
			said,
			...(review === "" ? {} : { review }),
		},
	];
}

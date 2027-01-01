import { slack, localOwner } from "./bridges.ts";
import { provision } from "./slack-server.ts";
import type { Portal, Room, Policy } from "./trust.ts";
export function matchesPolicy(p: Policy) {
	return (
		p.user === localOwner &&
		/^T[A-Z0-9]+$/.test(p.team) &&
		/^T[A-Z0-9]+-[UW][A-Z0-9]+$/.test(p.login) &&
		p.login.startsWith(p.team + "-")
	);
}
export async function connected(config: Policy) {
	const { logins } = await provision("whoami");
	return logins?.some((l) => l.id === config.login && l.state?.state_event === "CONNECTED") ?? false;
}
export function portal(row: Portal, config: Policy): Room | undefined {
	if (
		row.sender !== slack.bot ||
		row.bot !== slack.bot ||
		row.protocol !== slack.protocol ||
		row.team !== config.team ||
		row.kind === "space"
	)
		return;
	if (row.membership !== "join" && (row.membership !== "invite" || row.inviter !== slack.bot)) return;
	if (!/^!(?:[A-Za-z0-9_-]{43}|[^\s/:]+:matrix\.localhost)$/.test(row.id)) return;
	if (typeof row.channel !== "string" || !row.channel.startsWith(config.team + "-")) return;
	const channel = row.channel.slice(config.team.length + 1);
	if (!/^[CDG][A-Z0-9]+$/.test(channel)) return;
	return {
		id: row.id,
		label: typeof row.label === "string" && row.label.trim() ? row.label : channel,
		dm: channel.startsWith("D") || row.kind === "dm" || row.kind === "group_dm",
	};
}

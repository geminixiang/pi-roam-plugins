import { localOwner } from "./bridges.ts";
import { key } from "./routing.ts";

function line(value: unknown) {
	return typeof value === "string" ? value.replace(/[\r\n\u2028\u2029]/g, " ") : "";
}
export function notice(room: string, event: Record<string, unknown>) {
	const { id, subject, time, reason, data } = event;
	if (
		event.specversion !== "1.0" ||
		event.source !== "github" ||
		event.type !== "com.github.notification" ||
		typeof subject !== "string" ||
		!/^[-\w.]+\/[-\w.]+$/.test(subject) ||
		subject.split("/").some((x) => x === "." || x === "..") ||
		typeof time !== "string" ||
		!Number.isFinite(Date.parse(time)) ||
		line(time) !== time ||
		typeof reason !== "string" ||
		!/^\w+$/.test(reason) ||
		!data ||
		typeof data !== "object" ||
		!("notification" in data) ||
		typeof data.notification !== "string" ||
		!data.notification ||
		id !== `${data.notification}:${time}`
	)
		throw Error("Invalid GitHub notification");
	const title = "title" in data ? line(data.title) : "";
	const kind = "kind" in data ? line(data.kind) : "";
	const link = "url" in data && typeof data.url === "string" ? data.url : "";
	const url =
		link.startsWith(`https://github.com/${subject}/`) &&
		/^https:\/\/github\.com\/[-\w.]+\/[-\w.]+\/(issues|pull)\/[1-9]\d*$/.test(link)
			? link
			: "https://github.com/notifications";
	const mentioned = event.mentionsme === true;
	const txn = key("github", room, id);
	const content = {
		msgtype: "m.notice",
		body: [["GitHub", subject, kind, reason].filter(Boolean).join(" · "), title, url, time]
			.filter(Boolean)
			.join("\n"),
		"m.mentions": mentioned ? { user_ids: [localOwner] } : {},
		"dev.geminixiang.github": { repository: subject, kind, reason, url, time, mentioned },
	};
	return { txn, content };
}

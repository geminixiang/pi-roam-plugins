import type { Item } from "../contract.ts";
import { type CloudEvent, isRecord } from "./cloud-event.ts";

const TITLE_MAX = 300;
const TITLES = ["title", "summary", "content", "note"] as const;

export function summaryOf(seq: number, event: CloudEvent): Item {
	const data = isRecord(event.data) ? event.data : {};
	const said = TITLES.map((name) => data[name]).find((value) => typeof value === "string" && value.trim() !== "");
	const [line = ""] = (typeof said === "string" ? said : event.type).trim().split("\n");
	return {
		seq,
		source: event.source,
		type: event.type,
		subject: event.subject ?? "",
		title: line.slice(0, TITLE_MAX),
		url: webAddress(data.url),
		time: event.time ?? "",
	};
}

function webAddress(value: unknown): string {
	if (typeof value !== "string") return "";
	const protocol = URL.parse(value)?.protocol;
	return protocol === "https:" || protocol === "http:" ? value : "";
}

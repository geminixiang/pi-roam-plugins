import { formatTime } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Item } from "../contract.ts";
import { messages } from "../i18n/messages.ts";
import styles from "./inbox.module.css";

const WHEN = { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" } as const;
const NAMES: Readonly<Record<string, string>> = { github: "GitHub", beeper: "Beeper", mail: "Mail" };

export function ItemRow({ item: { source, subject, title, url, time } }: { readonly item: Item }) {
	const { t } = useMessages(messages);
	const at = Date.parse(time);
	const from = source === "pi-roam" ? t("yours") : (NAMES[source] ?? source);
	const about = [from, subject, Number.isNaN(at) ? "" : formatTime(at, WHEN)].filter((part) => part !== "");
	return (
		<li className={styles.item} data-inbox-item={source}>
			{url === "" ? (
				<strong>{title}</strong>
			) : (
				<a href={url} rel="noreferrer" target="_blank">
					{title}
				</a>
			)}
			<span>{about.join(" · ")}</span>
		</li>
	);
}

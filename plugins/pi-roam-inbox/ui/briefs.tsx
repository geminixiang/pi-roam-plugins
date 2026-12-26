import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Digest } from "../contract.ts";
import { messages } from "../i18n/messages.ts";
import styles from "./inbox.module.css";
const order = ["act", "investigate", "track", "quiet"] as const;
export function Briefs({ briefs, searching }: { briefs: readonly Digest[]; searching: boolean }) {
	const { t } = useMessages(messages);
	return (
		<>
			{order.map((zone) => {
				const rows = briefs.filter((row) => row.attention === zone);
				if (!rows.length) return null;
				const list = (
					<ul className={styles.items}>
						{rows.map(({ brief: { url, title, repo, todo, because, turn } }) => (
							<li className={styles.item} data-inbox-brief={zone} key={url}>
								<a href={url} rel="noreferrer" target="_blank">
									{title}
								</a>
								<span>{repo}</span>
								{zone !== "quiet" && <p>{todo || t("notRead")}</p>}
								{because && <span>{because}</span>}
								{zone === "quiet" && turn === "done" && <span>{t("resolved")}</span>}
							</li>
						))}
					</ul>
				);
				const heading = t(zone, rows.length);
				return zone === "act" || searching ? (
					<section className={styles.zone} key={zone} data-inbox-zone={zone}>
						<h3>{heading}</h3>
						{list}
					</section>
				) : (
					<details className={styles.zone} key={zone} data-inbox-zone={zone}>
						<summary>{heading}</summary>
						{list}
					</details>
				);
			})}
		</>
	);
}

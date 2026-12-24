import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Turn } from "../brief/brief.ts";
import type { Brief } from "../contract.ts";
import { messages } from "../i18n/messages.ts";
import styles from "./inbox.module.css";

const OPEN: readonly Turn[] = ["me", "unclear", "others"];

export function Briefs({ briefs }: { readonly briefs: readonly Brief[] }) {
	const { t } = useMessages(messages);
	const inTurn = (turn: Turn) => briefs.filter((brief) => brief.turn === turn);
	const done = inTurn("done");
	return (
		<>
			{OPEN.map((turn) => {
				const list = inTurn(turn);
				return list.length === 0 ? null : (
					<section className={styles.zone} data-inbox-zone={turn} key={turn}>
						<h3>{t(turn, list.length)}</h3>
						<BriefList briefs={list} />
					</section>
				);
			})}
			{done.length === 0 ? null : (
				<details className={styles.zone} data-inbox-zone="done">
					<summary>{t("done", done.length)}</summary>
					<BriefList briefs={done} />
				</details>
			)}
		</>
	);
}

function BriefList({ briefs }: { readonly briefs: readonly Brief[] }) {
	const { t } = useMessages(messages);
	return (
		<ul className={styles.items}>
			{briefs.map(({ url, title, repo, turn, who, todo, because }) => (
				<li className={styles.item} data-inbox-brief={turn} key={url}>
					<a href={url} rel="noreferrer" target="_blank">
						{title}
					</a>
					<span>{turn === "others" && who !== "" ? `${repo} · ${t("waitsFor", who)}` : repo}</span>
					{turn === "done" ? null : <p>{todo === "" ? t("notRead") : todo}</p>}
					{turn === "done" || because === "" ? null : <span>{because}</span>}
				</li>
			))}
		</ul>
	);
}

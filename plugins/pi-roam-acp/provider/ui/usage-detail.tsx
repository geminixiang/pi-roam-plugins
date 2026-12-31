import { formatNumber, type SessionId } from "@earendil-works/pi-roam/v1";
import { createPortal, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState, useRef } from "react";
import { messages } from "../../i18n/messages.ts";
import { AcpUsage, type UsageRows } from "../usage.ts";
import styles from "./usage.module.css";

const fields = ["rows"] as const;
export function UsageDetail({ session }: { session: SessionId }) {
	const marker = useRef<HTMLSpanElement>(null);
	const [slot] = useState(() => document.createElement("div"));
	const hold = useHeld(AcpUsage, { session }, fields);
	const rows = hold.kind === "ready" ? hold.held.data.rows : undefined;
	useEffect(() => {
		const footer = marker.current?.closest("[data-composer-footer]");
		if (!footer) return;
		const sync = () => {
			const id = footer
				.querySelector('[data-composer-figures] [data-figure="cost"][aria-expanded="true"]')
				?.getAttribute("aria-controls");
			const panel = id ? document.getElementById(id) : null;
			if (panel?.matches('[data-figure-detail="cost"]')) {
				if (slot.parentElement !== panel && slot.hasChildNodes())
					panel.insertBefore(slot, panel.querySelector(":scope > section:has([data-cost-agent])"));
			} else slot.remove();
		};
		const observer = new MutationObserver(sync);
		observer.observe(footer, { subtree: true, attributeFilter: ["aria-controls", "aria-expanded"] });
		sync();
		return () => {
			observer.disconnect();
			slot.remove();
		};
	}, [slot]);
	return (
		<>
			<span ref={marker} hidden />
			{rows && rows.length > 0 && createPortal(<Usage rows={rows} />, slot)}
		</>
	);
}

function Usage({ rows }: { rows: UsageRows }) {
	const { t } = useMessages(messages);
	return (
		<section className={styles.detail} data-acp-usage="">
			<div className={styles.heading}>
				<strong>
					{t("usageTitle")} · {t("usageSession")}
				</strong>
				<button
					type="button"
					onClick={(event) => {
						const panel = event.currentTarget.closest('[data-figure-detail="cost"]');
						panel?.querySelector<HTMLButtonElement>('[data-cost-agent=""]')?.focus();
					}}
				>
					{t("usageAgents")} ↓
				</button>
			</div>
			{rows.map((row) => (
				<div key={row.model} className={styles.model}>
					<strong>{row.model}</strong>
					<div>
						<span>{t("usageDollars")}</span>
						<span>{row.usd > 0 ? t("money", row.usd) : t("usageUnknown")}</span>
					</div>
					{row.input + row.output + row.cacheRead + row.cacheWrite > 0 ? (
						(["input", "output", "cacheRead", "cacheWrite"] as const).map((key) => (
							<div key={key}>
								<span>{t(key)}</span>
								<span>{formatNumber(row[key])}</span>
							</div>
						))
					) : (
						<small>{t("usageNoTokens")}</small>
					)}
				</div>
			))}
			<small>{t("usageScope")}</small>
		</section>
	);
}

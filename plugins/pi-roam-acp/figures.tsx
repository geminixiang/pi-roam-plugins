// The figures below the composer, where and as a Pi session's stand: how full the context is, the last turn's cache hit
// rate, the cost. Each opens its detail. What an agent doesn't report isn't shown. On a narrow composer the cache's
// detail moves into the context's, as in a Pi session.
import { Meter } from "@earendil-works/elanor-react";
import { formatNumber } from "@earendil-works/pi-roam/v1";
import { Popover, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import type { Tokens, Usage } from "./contract.ts";
import styles from "./figures.module.css";
import { messages } from "./messages.ts";
import { hitRate, promptOf } from "./usage.ts";

export function Figures({ usage }: { readonly usage: Usage }) {
	const { t } = useMessages(messages);
	const { used, size, last, total, cost, lastCost } = usage;
	const share = size === 0 ? 0 : Math.min(used / size, 1);
	const near = share >= 0.95 ? "negative" : share >= 0.8 ? "warning" : "neutral";
	const rate = hitRate(last);
	const cache =
		rate === undefined ? null : (
			<Detail
				figure={percent(rate)}
				foot={[t("cacheConversation"), percent(hitRate(total) ?? 0)]}
				parts={[
					{ key: "read", label: t("cacheRead"), value: last.read },
					{ key: "written", label: t("cacheWritten"), value: last.written },
					{ key: "input", label: t("cacheMissed"), value: last.input },
				]}
				title={t("cacheTitle")}
				whole={promptOf(last)}
			/>
		);
	return (
		<div className={styles.figures} data-acp-figures="">
			{size === 0 ? null : (
				<Figure
					detail={
						<>
							<Detail
								title={<Popover.Title>{t("contextName")}</Popover.Title>}
								figure={t("contextShare", percent(share))}
								foot={[t("contextFree"), `${t("tokens", Math.max(size - used, 0))} / ${t("tokens", size)}`]}
								parts={[{ key: "used", label: t("contextUsed"), value: used }]}
								whole={size}
							/>
							<div className={styles.whenNarrow}>{cache}</div>
						</>
					}
					kind="context"
					name={t("contextFigureName", formatNumber(used), formatNumber(size))}
				>
					<Meter.Root aria-hidden className={styles.meter} render={<span />} semantic={near} value={share * 100}>
						<Meter.Track className={styles.track} render={<span />}>
							<Meter.Indicator className={near === "neutral" ? styles.calm : undefined} render={<span />} />
						</Meter.Track>
					</Meter.Root>
					<span className={styles.value}>
						{t("tokens", used)}/{t("tokens", size)}
					</span>
				</Figure>
			)}
			{rate === undefined ? null : (
				<Figure
					detail={
						<>
							<Popover.Title className={styles.unseen}>{t("cacheTitle")}</Popover.Title>
							{cache}
						</>
					}
					kind="cache"
					name={`${t("cacheTitle")}: ${percent(rate)}`}
				>
					{t("cacheFigure", percent(rate))}
				</Figure>
			)}
			{cost === undefined ? null : (
				<Figure
					detail={
						<>
							<Detail
								title={<Popover.Title>{t("costTitle")}</Popover.Title>}
								figure={t("money", cost)}
								foot={lastCost === undefined ? undefined : [t("costLast"), t("money", lastCost)]}
								parts={[]}
								whole={0}
							/>
						</>
					}
					kind="cost"
					name={`${t("costTitle")}: ${t("money", cost)}`}
				>
					{t("costFigure", cost)}
				</Figure>
			)}
		</div>
	);
}

const percent = (share: number) => formatNumber(share, { style: "percent" });

function Figure({
	kind,
	name,
	detail,
	children,
}: {
	readonly kind: "context" | "cache" | "cost";
	readonly name: string;
	readonly detail: ReactNode;
	readonly children: ReactNode;
}) {
	const popup = usePopup();
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger aria-label={name} className={styles.figure} data-figure={kind}>
				{children}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" side="top" sideOffset={4}>
					<Popover.Popup>{detail}</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

type Part = { readonly key: "used" | Exclude<keyof Tokens, "output">; readonly label: string; readonly value: number };

function Detail({
	title,
	figure,
	parts,
	whole,
	foot,
}: {
	readonly title: ReactNode;
	readonly figure: string;
	readonly parts: readonly Part[];
	readonly whole: number;
	readonly foot: readonly [label: string, value: string] | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<section className={styles.detail}>
			<header>
				{typeof title === "string" ? <span>{title}</span> : title}
				<strong>{figure}</strong>
			</header>
			{whole > 0 ? (
				<span aria-hidden className={styles.bar}>
					{parts.map(({ key, value }) =>
						value > 0 ? <span data-part={key} key={key} style={{ flexGrow: value / whole }} /> : null,
					)}
				</span>
			) : null}
			<dl>
				{parts.map(({ key, label, value }) => (
					<div data-part={key} key={key}>
						<dt>{label}</dt>
						<dd>{t("tokens", value)}</dd>
					</div>
				))}
				{foot === undefined ? null : (
					<div>
						<dt>{foot[0]}</dt>
						<dd>{foot[1]}</dd>
					</div>
				)}
			</dl>
		</section>
	);
}

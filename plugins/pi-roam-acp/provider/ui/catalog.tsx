import { Stack } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ArrowBackIcon,
	ChoiceRow,
	ChevronRightIcon,
	RefreshIcon,
	RowHeading,
	RowList,
	RowNote,
	SearchField,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "../../i18n/messages.ts";
import type { Entry } from "../directory.ts";
import styles from "./catalog.module.css";

const sections = ["installed", "install", "manual"] as const;
const headings = { installed: "directoryInstalled", install: "directoryInstall", manual: "directoryManual" } as const;

export function Catalog({
	entries,
	entry,
	select,
	blocked,
	refresh,
}: {
	entries: readonly Entry[];
	entry: Entry | undefined;
	select: (id: string | undefined) => void;
	blocked: boolean;
	refresh: () => void;
}) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	if (entry) {
		const manual = entry.state === "manual";
		return (
			<Stack align="stretch" gap="small">
				<RowList>
					<ActionRow
						Icon={ArrowBackIcon}
						data={{ "data-acp-change-entry": "" }}
						label={t("directoryChange")}
						onChoose={() => select(undefined)}
					/>
				</RowList>
				<div className={styles.info} data-acp-selected={entry.id} aria-live="polite">
					<strong>
						{entry.label}
						{entry.state === "install" ? ` · ${entry.version}` : ""}
					</strong>
					<div>{t(headings[entry.state])}</div>
					{entry.source ? (
						<div>
							{t("directorySource")}: <code>{entry.source}</code>
						</div>
					) : null}
					{entry.url.startsWith("https://") ? (
						<a href={entry.url} target="_blank" rel="noopener noreferrer">
							{entry.url}
						</a>
					) : null}
				</div>
				{manual ? (
					<>
						<RowNote>{t("directoryGuide")}</RowNote>
						<RowList>
							<ActionRow Icon={RefreshIcon} label={t("directoryRetry")} onChoose={refresh} />
						</RowList>
					</>
				) : (
					<RowNote>
						<output>
							{blocked ? (
								t(entry.state === "install" ? "directoryWorking" : "adding", entry.label)
							) : (
								<>
									{t(entry.state === "install" ? "directorySetup" : "directoryRun")} {t("directoryTrust")}
								</>
							)}
						</output>
					</RowNote>
				)}
			</Stack>
		);
	}
	const words = query.trim().toLowerCase().split(/\s+/);
	const matches = entries
		.filter(({ label, id }) => words.every((word) => `${label} ${id}`.toLowerCase().includes(word)))
		.toSorted((a, b) => a.label.localeCompare(b.label));
	return (
		<Stack align="stretch" gap="small">
			<SearchField
				data={{ "data-acp-directory-search": "" }}
				value={query}
				onChange={setQuery}
				placeholder={t("directorySearch")}
				clearLabel={t("directoryClear")}
				autoFocus={false}
			/>
			<div className={styles.list} key={query}>
				{matches.length === 0 ? <RowNote>{t("directoryEmpty")}</RowNote> : null}
				{sections.map((state) => {
					const group = matches.filter((item) => item.state === state);
					if (!group.length) return null;
					return (
						<section key={state} data-acp-section={state}>
							<RowHeading>{t(headings[state])}</RowHeading>
							<RowList>
								{group.map((item) => (
									<ChoiceRow
										key={item.id}
										Icon={undefined}
										data={{ "data-acp-entry": item.id }}
										name={item.label}
										description={item.state === "install" ? item.version : ""}
										end={<ChevronRightIcon />}
										onChoose={() => select(item.id)}
									/>
								))}
							</RowList>
						</section>
					);
				})}
			</div>
		</Stack>
	);
}

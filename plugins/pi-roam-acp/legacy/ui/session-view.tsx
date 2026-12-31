import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TranscriptColumn } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useRef } from "react";
import type { AcpSessionKind } from "../../contract.ts";
import { messages } from "../../i18n/messages.ts";
import { rowsOf } from "./transcript-groups.ts";
import { ItemRow, RunRow } from "./transcript-rows.tsx";
import styles from "./session-view.module.css";
export const SESSION_READ = ["items"] as const;
export function SessionScreen({ held }: ThingViewProps<typeof AcpSessionKind, typeof SESSION_READ>) {
	const { items } = held.data;
	const { t } = useMessages(messages);
	const action = useAction(held);
	const end = useRef<HTMLDivElement>(null);
	const newest = items.rows[0]?.seq;
	useLayoutEffect(() => {
		if (newest !== undefined && end.current) end.current.scrollTop = end.current.scrollHeight;
	}, [newest]);
	return (
		<div className={styles.screen} data-acp-session="history">
			<div className={styles.scroller} ref={end}>
				<TranscriptColumn>
					<div className={styles.rows}>
						{items.moreAfter && (
							<Button
								disabled={action.pending}
								hierarchy="tertiary"
								onClick={() => action.run(async (ctx) => held.can.read?.more(ctx))}
							>
								{t("earlier")}
							</Button>
						)}
						<ErrorLine text={action.error} />
						{rowsOf(items.rows.toReversed()).map((row) =>
							row.kind === "one" ? (
								<ItemRow item={row.item} key={row.item.seq} />
							) : (
								<RunRow key={row.steps[0]?.seq} steps={row.steps} />
							),
						)}
						<p className={styles.empty}>{t("historyOnly")}</p>
					</div>
				</TranscriptColumn>
			</div>
		</div>
	);
}

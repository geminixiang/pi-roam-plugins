import { PlugConnectIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "../i18n/messages.ts";
import styles from "./connectors.module.css";
import { useConnectorsSheet } from "./use-connectors-sheet.tsx";

export function StartScreenButton({ where }: ComposerButtonProps) {
	return where.session === undefined ? <ConnectorsPill /> : null;
}

function ConnectorsPill() {
	const { t } = useMessages(messages);
	const connectors = useConnectorsSheet();
	if (connectors === undefined) return null;
	const { connected, open, sheet } = connectors;
	return (
		<>
			<button
				aria-label={t("openWith", connected)}
				className={styles.pill}
				data-connectors-open=""
				onClick={open}
				type="button"
			>
				<PlugConnectIcon />
				{t("open")}
				{connected === 0 ? null : <span className={styles.count}>{connected}</span>}
			</button>
			{sheet}
		</>
	);
}

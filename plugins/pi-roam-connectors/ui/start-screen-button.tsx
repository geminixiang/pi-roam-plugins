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
	const { open, sheet } = useConnectorsSheet();
	return (
		<>
			<button className={styles.pill} data-connectors-open="" onClick={open} type="button">
				<PlugConnectIcon />
				{t("open")}
			</button>
			{sheet}
		</>
	);
}

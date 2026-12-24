import { PlugConnectIcon, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "../i18n/messages.ts";
import { ConnectorsSheet } from "./connectors-sheet.tsx";
import styles from "./connectors.module.css";
import { useConnections } from "./use-connections.ts";

const SHEET = "connectors";

export function StartScreenButton({ where }: ComposerButtonProps) {
	return where.session === undefined ? <ConnectorsButton /> : null;
}

function ConnectorsButton() {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const connections = useConnections();
	if (connections === undefined) return null;
	const { connected } = connections;
	return (
		<>
			<button
				aria-label={t("openWith", connected)}
				className={styles.pill}
				data-connectors-open=""
				onClick={() => sheet.open(SHEET)}
				type="button"
			>
				<PlugConnectIcon />
				{t("open")}
				{connected === 0 ? null : <span className={styles.count}>{connected}</span>}
			</button>
			{sheet.isOpen(SHEET) ? <ConnectorsSheet connections={connections} onClose={() => sheet.close()} /> : null}
		</>
	);
}

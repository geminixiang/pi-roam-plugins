import { Button } from "@earendil-works/elanor-react";
import { PlugConnectIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../i18n/messages.ts";
import { useConnectorsSheet } from "./use-connectors-sheet.tsx";

export function SidebarButton() {
	const { t } = useMessages(messages);
	const connectors = useConnectorsSheet();
	if (connectors === undefined) return null;
	const { open, sheet } = connectors;
	return (
		<>
			<Button data-connectors-sidebar="" iconStart={<PlugConnectIcon />} onClick={open} hierarchy="tertiary">
				{t("open")}
			</Button>
			{sheet}
		</>
	);
}

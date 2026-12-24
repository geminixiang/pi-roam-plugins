import { Button } from "@earendil-works/elanor-react";
import { TaskAltIcon, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../i18n/messages.ts";
import { InboxSheet } from "./inbox-sheet.tsx";

const SHEET = "inbox";

export function SidebarButton() {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<>
			<Button data-inbox-open="" hierarchy="tertiary" iconStart={<TaskAltIcon />} onClick={() => sheet.open(SHEET)}>
				{t("title")}
			</Button>
			{sheet.isOpen(SHEET) ? <InboxSheet onClose={() => sheet.close()} /> : null}
		</>
	);
}

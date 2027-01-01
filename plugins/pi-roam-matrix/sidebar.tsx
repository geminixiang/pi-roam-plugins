import { Button } from "@earendil-works/elanor-react";
import { ForumIcon, SheetFrame, useMe, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { AccountPanel } from "./account-view.tsx";
import { messages } from "./messages.ts";

const key = "geminixiang-matrix-account";
export function MatrixButton() {
	const me = useMe();
	const sheet = useSheet();
	const { t } = useMessages(messages);
	if (me?.kind !== "person" || !me.owner) return null;
	const label = t("accountTitle");
	return (
		<>
			<Button data-matrix-sidebar="" hierarchy="tertiary" iconStart={<ForumIcon />} onClick={() => sheet.open(key)}>
				{label}
			</Button>
			{sheet.isOpen(key) ? (
				<SheetFrame title={label} onClose={() => sheet.close()}>
					<div style={{ padding: "1rem", overflow: "auto", minWidth: 0 }}>
						<AccountPanel />
					</div>
				</SheetFrame>
			) : null}
		</>
	);
}

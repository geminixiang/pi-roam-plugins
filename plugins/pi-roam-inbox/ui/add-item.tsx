import { Button } from "@earendil-works/elanor-react";
import { type Access, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { InboxKind } from "../contract.ts";
import { messages } from "../i18n/messages.ts";
import styles from "./inbox.module.css";

export function AddItem({
	add,
	online,
}: {
	readonly add: Access<typeof InboxKind.contract, "add"> | undefined;
	readonly online: boolean;
}) {
	const { t } = useMessages(messages);
	const [title, setTitle] = useState("");
	const action = useAction(add);
	if (add === undefined) return null;
	return (
		<form
			className={styles.add}
			onSubmit={(event) => {
				event.preventDefault();
				if (!online || title.trim() === "") return;
				void action.run(async (ctx) => {
					await add.addNote({ title }, ctx);
					setTitle("");
				});
			}}
		>
			<input
				aria-label={t("add")}
				className={styles.field}
				data-inbox-title=""
				maxLength={500}
				onChange={(event) => setTitle(event.target.value)}
				placeholder={t("add")}
				value={title}
			/>
			<Button disabled={!online || action.pending || title.trim() === ""} type="submit">
				{t("addButton")}
			</Button>
			<ErrorLine text={online ? action.error : undefined} />
		</form>
	);
}

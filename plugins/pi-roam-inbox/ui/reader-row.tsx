import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Access, ErrorLine, RowList, RowNote, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useMemo } from "react";
import type { InboxKind, ReaderChoice } from "../contract.ts";
import { messages } from "../i18n/messages.ts";

export function ReaderRow({
	workspace,
	reader,
	waiting,
	edit,
}: {
	readonly workspace: WorkspaceId;
	readonly reader: ReaderChoice | null;
	readonly waiting: number;
	readonly edit: Access<typeof InboxKind.contract, "add"> | undefined;
}) {
	const { t } = useMessages(messages);
	const held = useSessionModels(workspace, "new");
	const action = useAction(edit);
	const models = held.kind === "ready" ? held.rows : undefined;
	const value = useMemo(() => (reader === null ? null : ({ ...reader, thinking: "low" } as never)), [reader]);
	if (edit === undefined) return null;
	const choose = (next: ReaderChoice | null) => void action.run((ctx) => edit.setReader({ reader: next }, ctx));
	return (
		<div data-inbox-reader={reader?.model ?? ""}>
			<RowNote>{reader === null ? t("readerOff") : waiting === 0 ? t("readerOn") : t("reading", waiting)}</RowNote>
			<RowList>
				<ModelPicker
					models={models}
					onChange={({ provider, model }) => choose({ provider, model })}
					onNone={() => choose(null)}
					value={value}
					variant="rows"
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</div>
	);
}

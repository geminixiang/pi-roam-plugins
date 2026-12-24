import { checkValue, type JsonValue } from "@earendil-works/pi-roam/v1";
import type { CardCall, ToolCall, ToolCard, Label } from "@earendil-works/pi-roam/v1/web/transcript";
import { StepArgs, StepDetails } from "../contract.ts";
import type { FileChange, ToolKind } from "../../acp/types.ts";
import { messages } from "../../i18n/messages.ts";
import { Change } from "../../ui/file-change.tsx";
import styles from "../../ui/file-change.module.css";

const KINDS = { read: "read", edit: "edit", run: "command", search: "search", other: "tool" } as const satisfies Record<
	ToolKind,
	Label["kind"]
>;

function argsOf({ args }: CardCall): StepArgs | undefined {
	return args.kind === "object" && checkValue(StepArgs, args.value) === undefined
		? (args.value as StepArgs)
		: undefined;
}

function changesOf(details: JsonValue | undefined): readonly FileChange[] {
	return checkValue(StepDetails, details) === undefined ? (details as { changes: FileChange[] }).changes : [];
}

function label(call: CardCall): Label {
	const args = argsOf(call);
	const title = args?.title ?? "";
	return title === ""
		? { kind: "tool", verb: messages.message("step") }
		: { kind: KINDS[args?.kind ?? "other"], verb: messages.message("running", title), object: title };
}

export const stepCard: ToolCard = {
	describe: label,
	summary: (count, place) => ({ message: messages.message("used", count, place), count }),
	input: () => null,
	detail: ({ call }: { call: ToolCall }) => {
		const changes = changesOf(call.details);
		return (
			<div className={styles.stepDetail}>
				{changes.map((change, index) => (
					<Change change={change} key={`${change.path}-${index}`} />
				))}
				{call.output === "" ? null : <pre className={styles.detail}>{call.output}</pre>}
			</div>
		);
	},
};

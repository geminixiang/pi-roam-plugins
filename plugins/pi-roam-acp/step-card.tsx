// How a coding agent's step reads in Pi's own transcript: as Pi's own tools do, with what changed in a file below it.
import { checkValue, type JsonValue } from "@earendil-works/pi-roam/v1";
import type { CardCall, ToolCall, ToolCard, Label } from "@earendil-works/pi-roam/v1/web/transcript";
import { StepArgs, StepDetails } from "./agent-contract.ts";
import type { FileChange, ToolKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { Change } from "./rows.tsx";
import styles from "./session-view.module.css";

const KINDS = { read: "read", edit: "edit", run: "command", search: "search", other: "tool" } as const satisfies Record<
	ToolKind,
	Label["kind"]
>;

/** The step's arguments; a stored call may hold anything. */
function argsOf({ args }: CardCall): StepArgs | undefined {
	return args.kind === "object" && checkValue(StepArgs, args.value) === undefined
		? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- just checked.
			(args.value as StepArgs)
		: undefined;
}

function changesOf(details: JsonValue | undefined): readonly FileChange[] {
	return checkValue(StepDetails, details) === undefined
		? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- just checked.
			(details as { changes: FileChange[] }).changes
		: [];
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
				{changes.map((change) => (
					<Change change={change} key={change.path} />
				))}
				{changes.length > 0 || call.output === "" ? null : <pre className={styles.detail}>{call.output}</pre>}
			</div>
		);
	},
};

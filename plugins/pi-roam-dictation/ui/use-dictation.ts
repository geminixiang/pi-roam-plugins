import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { DictationKind } from "../contract.ts";

const INFO = ["info"] as const;
const SHOWN = ["recognizer", "percent"] as const;

export function useDictation() {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const workspace: WorkspaceId = pi.kind === "ready" ? pi.held.data.info.workspace : PI_WORKSPACE;
	const list = useThings(workspace, { kind: DictationKind });
	const row = pi.kind === "ready" && list.kind === "ready" ? list.rows[0] : undefined;
	const thing = row === undefined ? undefined : idOf(DictationKind, row);
	const hold = useThing(DictationKind, workspace, thing, SHOWN);
	if (hold.kind !== "ready") return undefined;
	const { use } = hold.held.can;
	return use === undefined ? undefined : { workspace, thing, data: hold.held.data, use };
}

export type Dictation = NonNullable<ReturnType<typeof useDictation>>;

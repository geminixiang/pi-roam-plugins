import { CustomAgentKind } from "../provider/custom.ts";
import { BACKGROUND_CONTEXT as ctx, NO_TIME, type SessionId } from "@earendil-works/pi-roam/v1";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { useThings } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { CodingAgentKind } from "../provider/contract.ts";
import { ActivityPanel, sessionActivity, type Activity } from "./activity/panel.tsx";

const fields = ["subagents", "archivedSubagents"] as const;
export const AcpBar = sessionActivity(Sessions);
function Sessions({ session }: { session: SessionId }) {
	const providers = useThings(session, { kind: CodingAgentKind });
	const custom = useThings(session, { kind: CustomAgentKind });
	const agent = useSessionAgent(session, fields);
	const open = useOpenConversation();
	if (!open || providers.kind !== "ready" || agent.kind !== "ready") return null;
	const { subagents, archivedSubagents } = agent.held.data;
	const archiver = agent.held.can.archive;
	function item(row: SubagentRow, archived: boolean): Activity[] {
		const { model, run, conversation, lastActivityAt, name } = row;
		if (!model) return [];
		const provider = available.find((p) => p.thing === model.provider);
		if (!provider) return [];
		const status =
			run.kind === "busy" || (run.kind === "idle" && lastActivityAt === NO_TIME)
				? "running"
				: run.kind === "idle"
					? "succeeded"
					: run.kind;
		return [
			{
				id: conversation,
				label: name,
				subtitle: `${provider.name} · ${model.model}`,
				status,
				archived,
				startedAt: run.kind === "busy" && run.work ? run.work.startedAt : lastActivityAt,
				open: () => show(conversation),
				...(archiver
					? { archive: (value: boolean) => archiver.archiveAgent({ conversation, archived: value }, ctx) }
					: {}),
			},
		];
	}
	const available = [...providers.rows, ...(custom.kind === "ready" ? custom.rows : [])];
	const show = open;
	const items = [
		...subagents.rows.flatMap((row) => item(row, false)),
		...archivedSubagents.rows.flatMap((row) => item(row, true)),
	];
	return <ActivityPanel kind="acp" items={items} />;
}

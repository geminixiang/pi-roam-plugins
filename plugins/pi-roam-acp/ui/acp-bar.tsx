import { BACKGROUND_CONTEXT as ctx, idOf, ThingsList, type SessionId } from "@earendil-works/pi-roam/v1";
import { useThing, useHeld, useLinks } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import { AGENT_TITLES } from "../acp/agents.ts";
import { AcpSessionKind, type AcpSessionId } from "../legacy/contract.ts";
import { ActivityPanel, sessionActivity, type Activity } from "./activity/panel.tsx";
const fields = ["activity", "agent"] as const;
const list = ["list"] as const;
export const AcpBar = sessionActivity(Sessions);
type Update = (id: string, activity?: Activity) => void;
function Sessions({ session }: { session: SessionId }) {
	const hold = useHeld(ThingsList, { workspace: session, kind: AcpSessionKind.name, from: "" }, list);
	const [items, setItems] = useState<ReadonlyMap<string, Activity>>(() => new Map());
	const update = useCallback<Update>(
		(id, value) =>
			setItems((before) => {
				const next = new Map(before);
				if (value) next.set(id, value);
				else next.delete(id);
				return next;
			}),
		[],
	);
	if (hold.kind !== "ready") return null;
	const rows = hold.held.data.list.rows.filter((row) => row.from === null);
	return (
		<>
			{rows.map((row) => {
				const id = idOf(AcpSessionKind, row);
				return id ? <Track key={id} session={session} id={id} label={row.name} update={update} /> : null;
			})}
			<ActivityPanel kind="acp" items={Array.from(items.values()).toSorted((a, b) => b.startedAt - a.startedAt)} />
		</>
	);
}
function Track({
	session,
	id,
	label,
	update,
}: {
	session: SessionId;
	id: AcpSessionId;
	label: string;
	update: Update;
}) {
	const hold = useThing(AcpSessionKind, session, id, fields);
	const links = useLinks();
	const ready = hold.kind === "ready" ? hold.held : undefined;
	const operate = ready?.can.operate;
	const state = ready?.data.activity;
	const agent = ready?.data.agent;
	useEffect(() => {
		if (!state || !agent) return;
		update(id, {
			id,
			label,
			subtitle: AGENT_TITLES[agent],
			status: state.state,
			archived: state.archived,
			startedAt: state.at,
			open: () => links.open({ kind: "thing", workspace: session, thing: id }),
			...(operate
				? {
						stop: () => operate.stop(ctx),
						archive: (archived: boolean) => operate.archiveActivity({ archived }, ctx),
					}
				: {}),
		});
		return () => update(id);
	}, [id, label, agent, state, operate, session, update, links]);
	return null;
}

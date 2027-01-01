import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { ArrowBackIcon, ChevronRightIcon, useHeld, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useMemo, useState } from "react";
import type { Reply } from "./account.ts";
import { AgentRules, type RuleInfo } from "./agent-rules.ts";
import { GrantsPanel } from "./grants-view.tsx";
import css from "./flow.module.css";
const fields = ["rules"] as const;
function RuleCard({ rule: r, reply }: { rule: RuleInfo; reply: Reply }) {
	const [type, name] = r.room.split(":");
	const scope =
		type === "workspace"
			? `${name} · 全工作區（含私訊）`
			: type === "dm"
				? `${name} · 私訊`
				: (reply.rooms.find((room) => room.id === r.room)?.name ?? r.room);
	const filters =
		[r.mention && "提及我", r.sender && `來自 ${r.sender}`, r.keyword && `包含「${r.keyword}」`]
			.filter(Boolean)
			.join("、") || "全部新訊息";
	const state = r.paused
		? "已暫停"
		: r.failed
			? "投遞失敗"
			: r.issue
				? "同步異常"
				: r.pending
					? `${r.pending} 待處理`
					: r.quiet
						? "稍後整理"
						: "監看中";
	return (
		<div className={css.rule} data-tone={r.paused || r.failed || r.issue ? "unknown" : "online"}>
			<div className={css.head}>
				<strong>{scope}</strong>
				<span className={css.pill}>{state}</span>
			</div>
			<div>
				{filters} · {r.quiet ? "下次聊天整理" : "符合時喚醒"}
			</div>
			<small>{r.trusted ? "透過工作區信任存取，無須逐一授權" : "透過聊天室授權存取"}</small>
		</div>
	);
}
export function AgentView({ reply, session, back }: { reply: Reply; session?: string; back: () => void }) {
	const [manual, manage] = useState(false);
	const ids = useMemo(() => (session ? [session as SessionId] : []), [session]);
	const names = useTargetNames({ workspaces: ids });
	const params = useMemo(() => (session ? { session } : undefined), [session]);
	const held = useHeld(AgentRules, params, fields);
	const rules = held.kind === "ready" ? held.held.data.rules : undefined;
	return (
		<Stack align="stretch" gap="medium">
			<div style={{ display: "flex", alignItems: "center", gap: 12 }}>
				<Button
					hierarchy="tertiary"
					iconStart={<ArrowBackIcon />}
					onClick={() => (manual ? manage(false) : back())}
				>
					返回
				</Button>
				<strong>{manual ? "額外聊天室授權" : "Agent 訂閱"}</strong>
			</div>
			{manual ? (
				<GrantsPanel key={reply.user} reply={reply} session={session} />
			) : (
				<>
					{session && (
						<strong style={{ overflowWrap: "anywhere" }}>
							{names.workspaces.get(ids[0])?.name || "Agent"}
							{rules && ` · ${rules.length} 筆訂閱`}
						</strong>
					)}
					{session && !rules ? (
						<Text>{held.kind === "loading" ? "正在讀取訂閱…" : "暫時無法讀取訂閱"}</Text>
					) : rules?.length ? (
						rules.map((rule) => <RuleCard key={rule.id} rule={rule} reply={reply} />)
					) : (
						<Text>尚無訂閱。直接在對話中告訴 Agent 要留意哪些訊息。</Text>
					)}
					<Button hierarchy="tertiary" iconEnd={<ChevronRightIcon />} onClick={() => manage(true)}>
						額外聊天室授權
					</Button>
				</>
			)}
		</Stack>
	);
}

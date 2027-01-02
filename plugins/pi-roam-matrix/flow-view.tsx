import { useMemo, useState } from "react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ChevronRightIcon, useHeld, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { Flow, type Health, type Traffic } from "./flow.ts";
import { useGitHub, phases } from "./github-view.tsx";
import css from "./flow.module.css";
const fields = ["health", "traffic"] as const;
const params = {};
const status = { online: "已連接", offline: "未連接", checking: "檢查中", unknown: "待確認" };
const stamp = (at: number) =>
	new Date(at).toLocaleTimeString("zh-TW", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
type Kind = "github" | "slack" | "matrix" | "agent";
export const titles = {
	github: "GitHub 通知設定",
	slack: "Slack 連線設定",
	matrix: "聊天室與帳號",
	agent: "Agent 訂閱",
};
export type Destination = { kind: Kind; session?: string };
type Navigate = { open: (destination: Destination) => void };
function Mark({ kind }: { kind: Kind }) {
	return (
		<svg
			className={css.mark}
			aria-hidden="true"
			viewBox="0 0 32 32"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			{kind === "slack" ? (
				["#36c5f0", "#2eb67d", "#ecb22e", "#e01e5a"].map((color, i) => (
					<g key={color} fill={color} stroke="none" transform={`rotate(${i * 90} 16 16)`}>
						<rect x="2" y="9.5" width="13" height="5.5" rx="2.75" />
						<path d="M15 8H12.25A2.75 2.75 0 1 1 15 5.25Z" />
					</g>
				))
			) : kind === "github" ? (
				<>
					<circle cx="9" cy="6" r="3" />
					<circle cx="23" cy="9" r="3" />
					<circle cx="9" cy="26" r="3" />
					<path d="M9 9v14m14-11c0 9-14 3-14 11" />
				</>
			) : kind === "matrix" ? (
				<path d="M6 3H3v26h3M26 3h3v26h-3M8 22V11m0 4c0-6 8-6 8 0v7m0-7c0-6 8-6 8 0v7" />
			) : (
				<>
					<rect x="4" y="8" width="24" height="19" rx="7" />
					<path d="M16 8V4m-5 12v3m10-3v3M4 16H2m26 0h2" />
				</>
			)}
		</svg>
	);
}
function Block({
	open,
	session,
	kind,
	title,
	sub,
	tone,
	state,
}: {
	open: Navigate["open"];
	session?: string;
	kind: Kind;
	title: string;
	sub: string;
	tone: Health["matrix"];
	state: string;
}) {
	return (
		<button
			type="button"
			className={css.block}
			data-node={kind}
			data-tone={tone}
			title={titles[kind]}
			onClick={() => open({ kind, session })}
		>
			<Mark kind={kind} />
			<span className={css.copy}>
				<strong>{title}</strong>
				<small>{sub}</small>
			</span>
			<span className={css.pill}>{state}</span>
			<ChevronRightIcon className={css.next} />
		</button>
	);
}
function Arrow({ active, pulse, caption }: { active: boolean; pulse: number; caption: string }) {
	const [initial] = useState(pulse);
	return (
		<div className={css.arrow} data-link={active ? "up" : "down"}>
			<svg width="20" height="38" viewBox="0 0 20 38" fill="none" aria-hidden="true">
				<path
					d="M10 0v34m-5-5 5 5 5-5"
					stroke="currentColor"
					strokeWidth="1.6"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
				{pulse > initial && (
					<circle className={css.packet} key={pulse} cx="10" cy="2" r="3.5" fill="currentColor" />
				)}
			</svg>
			<small>{caption}</small>
		</div>
	);
}
function GitHubBranch({ open, online }: Navigate & { online: boolean }) {
	const hold = useGitHub();
	const view = hold.kind === "ready" ? hold.held.data.view : undefined;
	const phase = view?.phase;
	const state = phase ? phases[phase] : hold.kind === "loading" ? "讀取中" : "無法讀取";
	return (
		<div className={css.source}>
			<Block
				open={open}
				kind="github"
				title="GitHub"
				sub="參與的討論"
				tone={phase === "error" ? "offline" : phase === "sending" ? "online" : "checking"}
				state={state}
			/>
			<Arrow
				active={online && phase === "sending"}
				key={view?.enabled ? "on" : "off"}
				pulse={view?.enabled ? view.last : 0}
				caption={view?.enabled && view.last ? "上次送達 " + stamp(view.last) : "GitHub 通知"}
			/>
		</div>
	);
}
function Diagram({
	open,
	health: h,
	traffic: t,
	rooms,
	owner,
}: {
	open: Navigate["open"];
	health: Health;
	traffic: Traffic;
	rooms: number;
	owner: boolean;
}) {
	const ids = useMemo(() => t.agents.map((a) => a.session as SessionId), [t.agents]);
	const names = useTargetNames({ workspaces: ids });
	const online = h.matrix === "online";
	return (
		<section className={css.diagram} aria-label="訊息資料流" data-matrix-flow="">
			<div className={css.head}>
				<strong>訊息流向</strong>
				<small>{h.checked ? "上次檢查 " + stamp(h.checked) : "檢查連線中…"}</small>
			</div>
			{owner && (
				<div className={css.sources}>
					<div className={css.source}>
						<Block
							open={open}
							kind="slack"
							title="Slack"
							sub={h.workspace || (h.slack === "offline" ? "點此連接工作區" : "工作區")}
							tone={h.slack}
							state={status[h.slack]}
						/>
						<Arrow
							active={online && h.slack === "online"}
							pulse={t.bridged}
							caption={t.bridged ? "最近收訊 " + stamp(t.bridged) : "Slack Bridge"}
						/>
					</div>
					<GitHubBranch open={open} online={online} />
				</div>
			)}
			<Block
				open={open}
				kind="matrix"
				title="Matrix"
				sub={
					h.trusted
						? `${rooms} 個已加入的聊天室 · Slack 橋接 ${h.rooms} 個`
						: `${rooms} 個已加入的聊天室` + (t.received && !t.bridged ? ` · 收訊 ${stamp(t.received)}` : "")
				}
				tone={h.matrix}
				state={status[h.matrix]}
			/>
			{t.agents.length === 0 ? (
				<>
					<Arrow active={false} pulse={0} caption="尚無訂閱" />
					<Block
						open={open}
						kind="agent"
						title="Agent"
						sub={
							h.trusted && h.workspace
								? `試著說「幫我留意 ${h.workspace} 提到我的訊息」`
								: "在對話中告訴 Agent 要留意哪些訊息"
						}
						tone="checking"
						state="待訂閱"
					/>
				</>
			) : (
				<div className={css.branches}>
					{t.agents.map((a) => {
						const unavailable = !online;
						const waiting = a.paused || a.issue || a.failed > 0 || unavailable;
						const label = a.paused
							? "已暫停"
							: a.failed
								? "投遞失敗"
								: a.issue
									? "同步異常"
									: unavailable
										? "待確認"
										: a.pending
											? `${a.pending} 待處理`
											: a.quiet === a.rules
												? "稍後整理"
												: "監看中";
						const sub = [
							a.mentions === a.rules ? "提及我" : `${a.rules} 筆訂閱`,
							a.quiet === a.rules ? "下次聊天整理" : a.quiet ? "含稍後整理" : "符合時喚醒",
							a.reviewed ? "已確認 " + stamp(a.reviewed) : "",
						]
							.filter(Boolean)
							.join(" · ");
						return (
							<div className={css.branch} key={a.session}>
								<Arrow
									active={!waiting}
									pulse={a.sent}
									caption={
										a.sent ? "最近通知 " + stamp(a.sent) : a.quiet === a.rules ? "保留待讀" : "訂閱篩選"
									}
								/>
								<Block
									open={open}
									kind="agent"
									session={a.session}
									title={names.workspaces.get(a.session as SessionId)?.name || "Agent"}
									sub={sub}
									tone={waiting ? "unknown" : "online"}
									state={label}
								/>
							</div>
						);
					})}
				</div>
			)}
		</section>
	);
}
export function FlowView({ rooms, owner, open }: Navigate & { rooms: number; owner: boolean }) {
	const view = useHeld(Flow, params, fields);
	if (view.kind !== "ready") return <div>{view.kind === "loading" ? "正在載入訊息流向…" : "暫時無法確認連線"}</div>;
	return <Diagram open={open} {...view.held.data} rooms={rooms} owner={owner} />;
}

import type { ReactNode } from "react";
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { GitHubSource, type SourceView } from "./github.ts";
import { localOwner } from "./bridges.ts";
import css from "./flow.module.css";

const fields = ["view"] as const;
export function useGitHub() {
	return useHeld(GitHubSource, {}, fields);
}
export const phases: Record<SourceView["phase"], string> = {
	off: "未啟用",
	starting: "啟用中",
	waiting: "等候通知",
	sending: "傳送中",
	error: "需要處理",
	stopping: "停用中",
};

export function GitHubPanel({ header, refreshing }: { header: ReactNode; refreshing: boolean }) {
	const hold = useGitHub();
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	if (!held)
		return (
			<>
				{header}
				<Text>
					{hold.kind === "loading"
						? "正在讀取 GitHub 通知設定…"
						: "無法讀取 GitHub 通知設定，請確認已使用本機 Matrix 擁有者帳號登入。"}
				</Text>
			</>
		);
	const { phase, enabled, last, room, error } = held.data.view;
	const removing = phase === "stopping" || (!enabled && phase === "error");
	const changing = action.pending || phase === "starting" || removing;
	return (
		<>
			<div inert={action.pending}>{header}</div>
			<section className={css.github} data-matrix-github="" aria-label="GitHub 通知">
				<Stack gap="medium" align="stretch">
					<output data-github-phase={phase}>
						<strong>{phases[phase]}</strong>
						{phase === "waiting"
							? " · 已啟用，不代表 GitHub 上游連線正常。"
							: phase === "off"
								? " · 目前不會轉送 GitHub 通知。"
								: null}
					</output>
					{room || last ? (
						<div className={css.details}>
							{room ? (
								<div data-github-room="">
									GitHub 聊天室
									<br />
									{room}
								</div>
							) : null}
							{last > 0 ? (
								<div data-github-last={last}>
									最近送達 Matrix：{new Date(last).toLocaleString("zh-TW", { hour12: false })}
								</div>
							) : null}
						</div>
					) : null}
					<Text>
						只轉送你參與的 GitHub 討論的新通知，包含私人儲存庫的名稱、標題、通知原因、時間與連結，不含內文。
					</Text>
					<Text>
						啟用後，以 {localOwner} 的身分送到本機 GitHub 私人聊天室。此聊天室不與其他伺服器互通，也不加密。
					</Text>
					{error || action.error ? <ErrorLine text={action.error || error} /> : null}
					{phase === "off" || phase === "error" || action.error ? (
						<div className={css.details}>
							請先在這部裝置的 mgrd 設定並啟動 <code>github-bridge</code>，確認已登入要接收通知的 GitHub 帳號。
						</div>
					) : null}
					<Button
						data-github-change={enabled || removing ? "disable" : "enable"}
						hierarchy={enabled ? "secondary" : "primary"}
						disabled={changing || refreshing}
						pending={action.pending}
						onClick={() => void action.run((ctx) => held.plain.change({ enabled: !enabled }, ctx))}
					>
						{removing ? "正在移除訂閱…" : enabled ? "停用 GitHub 通知" : "啟用 GitHub 通知"}
					</Button>
					<div className={css.details}>停用會保留已送達的訊息。重新啟用只接收新通知，不補送停用期間的通知。</div>
					<div className={css.details}>
						不會自動授權 Agent。請在只有你能讀取的對話中說「訂閱 GitHub 聊天室」，再確認授權卡片。
					</div>
				</Stack>
			</section>
		</>
	);
}

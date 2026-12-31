import { WorkspaceSettings } from "./workspace-access-view.tsx";
import { useEffect, useRef, useState } from "react";
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { type Held, useHeld, useAction, ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { Slack, type SlackReply, type SlackRequest } from "./slack.ts";
const labels: Record<string, string> = {
	enter_email: "Slack 工作信箱",
	enter_email_code: "信箱收到的 6 位驗證碼",
	two_factor: "Slack 雙重驗證碼",
	select_workspace: "選擇 Slack 工作區",
};
export function SlackPanel() {
	const state = useHeld(Slack, {}, []);
	if (state.kind !== "ready")
		return <Text>{state.kind === "loading" ? "正在檢查 Slack…" : "無法存取 Slack 管理介面"}</Text>;
	return <Form held={state.held} />;
}
function Form({ held }: { held: Held<typeof Slack> }) {
	const action = useAction(held);
	const { change } = held.plain;
	const ref = useRef(action);
	const [revision, refresh] = useState(0);
	const [reply, set] = useState<SlackReply>();
	const [value, edit] = useState("");
	const [consent, allow] = useState(false);
	useEffect(() => {
		ref.current = action;
	}, [action]);
	useEffect(() => {
		let live = true;
		void ref.current
			.overlap((ctx) => change({ action: "status", value: "", step: "" }, ctx))
			.then((r) => {
				if (live && r.kind === "done") set(r.value);
			});
		return () => {
			live = false;
		};
	}, [change]);
	const step = reply?.step ?? "";
	const label = labels[step];
	const workspace = step === "select_workspace";
	const email = step === "enter_email";
	async function send(op: SlackRequest["action"]) {
		if (action.pending) return;
		const r = await action.run((ctx) =>
			change({ action: op, step, consent, value: op === "submit" ? value : "" }, ctx),
		);
		edit("");
		allow(false);
		if (r.kind === "done") {
			set(r.value);
			refresh((x) => x + 1);
		}
	}
	return (
		<>
			<Stack gap="small" align="stretch">
				{!reply && !action.error && <Text>正在檢查連線…</Text>}
				{reply?.accounts.map((a, i) => (
					<Text key={i}>
						{a.name} ·{" "}
						{a.state === "CONNECTED"
							? "已連接"
							: a.state === "CONNECTING"
								? "連接中"
								: a.state === "BAD_CREDENTIALS"
									? "需要重新登入"
									: "尚未確認連線"}
					</Text>
				))}
				{reply?.status && <Text>{reply.status}</Text>}
				{reply && !step && !reply.accounts.length && (
					<Text>用工作信箱連接 Slack。若需要人機驗證，必須改用相容的 mautrix-manager。</Text>
				)}
				{reply && !label && <WorkspaceSettings key={revision} />}
				{label ? (
					<>
						<label>
							{label}
							{workspace ? (
								<select
									style={{ width: "100%", padding: 8 }}
									value={value}
									onChange={(e) => edit(e.currentTarget.value)}
								>
									<option value="">請選擇</option>
									{reply?.options.map((item) => (
										<option key={item} value={item}>
											{item}
										</option>
									))}
								</select>
							) : (
								<input
									key={step}
									type={email ? "email" : "password"}
									autoComplete={email ? "email" : "one-time-code"}
									value={value}
									onChange={(e) => edit(e.currentTarget.value)}
									style={{
										display: "block",
										boxSizing: "border-box",
										width: "100%",
										borderRadius: 8,
										border: "1px solid #8888",
										font: "inherit",
										background: "transparent",
										color: "inherit",
										padding: 10,
									}}
								/>
							)}
						</label>
						{email && (
							<Text>若 Slack 要求內嵌人機驗證或 SSO，這個版本會停在該步驟。請勿貼上 Cookie、Token 或密碼。</Text>
						)}
						{!email && (
							<label>
								<input type="checkbox" checked={consent} onChange={(e) => allow(e.currentTarget.checked)} />{" "}
								我有權同步到本機。若信箱只對應一個工作區，驗證後可能直接連接。Bridge
								可能同步多個對話，目前不能逐一限制匯入範圍。
							</label>
						)}
						<Button
							pending={action.pending}
							disabled={!value.trim() || (!email && !consent)}
							onClick={() => send("submit")}
						>
							{email ? "寄送驗證碼" : workspace ? "連接這個工作區" : "驗證並繼續"}
						</Button>
						<Button hierarchy="secondary" disabled={action.pending} onClick={() => send("cancel")}>
							取消登入
						</Button>
					</>
				) : (
					<>
						<Stack gap="small" align="stretch">
							{reply && step !== "error" && step !== "blocked" && (
								<Button disabled={action.pending} onClick={() => send("start")}>
									{reply.accounts.length ? "連接其他工作區" : "連接 Slack"}
								</Button>
							)}
							<Button hierarchy="secondary" disabled={action.pending} onClick={() => send("status")}>
								更新 Slack 狀態
							</Button>
						</Stack>
					</>
				)}
				<ErrorLine text={action.error} />
			</Stack>
		</>
	);
}

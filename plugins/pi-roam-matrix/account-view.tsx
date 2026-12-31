import { useState } from "react";
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import {
	type ThingSettingsProps,
	useHeld,
	useMe,
	type Held,
	useAction,
	ErrorLine,
} from "@earendil-works/pi-roam/v1/web";
import { Account, type AccountKind, type Reply } from "./account.ts";
const read = [] as const;
export function AccountSettings({ readOnly }: ThingSettingsProps<typeof AccountKind>) {
	const me = useMe();
	if (readOnly || me?.kind !== "person" || !me.owner) return <Text>僅限 Pi 擁有者</Text>;
	return <AccountPanel />;
}
export function AccountPanel() {
	if (!window.isSecureContext) return <Text>請透過 HTTPS 開啟 Roam 再登入。</Text>;
	return <Connect />;
}
function Connect() {
	const hold = useHeld(Account, {}, read);
	if (hold.kind !== "ready") return <Text>{hold.kind === "loading" ? "連線中…" : "無法存取 Matrix 管理介面"}</Text>;
	return <Panel held={hold.held} />;
}
function Panel({ held }: { held: Held<typeof Account> }) {
	const action = useAction(held);
	const [reply, set] = useState<Reply>();
	const [create, mode] = useState(false);
	const [name, user] = useState("owner");
	const [pwd, password] = useState("");
	const [again, confirm] = useState("");
	const inputStyle = {
		display: "block",
		font: "inherit",
		padding: 10,
		width: "100%",
		boxSizing: "border-box" as const,
		borderRadius: 8,
		border: "1px solid #8888",
		color: "inherit",
		background: "transparent",
	};
	async function run(which: "login" | "inspect" | "logout", room = "") {
		if (action.pending) return;
		const result = await action.run((ctx) =>
			which === "login"
				? held.plain.login({ name, password: pwd, mode: create ? "create" : "login" }, ctx)
				: which === "logout"
					? held.plain.logout({}, ctx)
					: held.plain.inspect({ room }, ctx),
		);
		password("");
		confirm("");
		if (result.kind === "done") set(result.value);
	}
	return (
		<Stack gap="medium" align="stretch">
			<Text>本機 Matrix · matrix.localhost</Text>
			{reply?.user ? (
				<>
					<Text>{reply.user}</Text>
					<Button disabled={action.pending} onClick={() => run("inspect")}>
						重新整理聊天室
					</Button>
					{reply.rooms.length === 0 && <Text>目前尚未加入聊天室。</Text>}
					{reply.rooms.map((r) => (
						<Button
							key={r.id}
							hierarchy="secondary"
							disabled={action.pending}
							onClick={() => run("inspect", r.id)}
						>
							{r.name}
						</Button>
					))}
					<Button disabled={action.pending} hierarchy="secondary" onClick={() => run("logout")}>
						登出
					</Button>
				</>
			) : (
				<>
					<Text>請使用 Matrix 帳號，不是 Slack 密碼。關閉設定後可能需要重新登入。此頁不授權 Agent 讀取訊息。</Text>
					<label>
						帳號
						<input
							style={inputStyle}
							autoComplete="username"
							value={name}
							onChange={(e) => user(e.currentTarget.value)}
						/>
					</label>
					<label>
						密碼
						<input
							type="password"
							style={inputStyle}
							autoComplete={create ? "new-password" : "current-password"}
							value={pwd}
							onChange={(e) => password(e.currentTarget.value)}
						/>
					</label>
					{create && (
						<label>
							再次輸入新密碼（至少 12 字）
							<input
								type="password"
								autoComplete="new-password"
								style={inputStyle}
								value={again}
								onChange={(e) => confirm(e.currentTarget.value)}
							/>
						</label>
					)}
					<Button
						pending={action.pending}
						disabled={!name || !pwd || (create && (pwd !== again || pwd.length < 12))}
						onClick={() => run("login")}
					>
						{create ? "建立本機帳號並登入" : "登入 Matrix"}
					</Button>
					<Button
						hierarchy="secondary"
						disabled={action.pending}
						onClick={() => {
							mode(!create);
							password("");
							confirm("");
							set(undefined);
						}}
					>
						{create ? "使用已有帳號" : "建立新帳號"}
					</Button>
				</>
			)}
			<ErrorLine text={action.error} />
			<Text>{reply?.status ?? ""}</Text>
			{reply?.lines.map((line, i) => (
				<div key={i} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
					{line}
				</div>
			))}
		</Stack>
	);
}

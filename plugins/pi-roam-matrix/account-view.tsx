import { localOwner } from "./bridges.ts";
import { FlowView, titles, type Destination } from "./flow-view.tsx";
import { AgentView } from "./agent-view.tsx";
import { GitHubPanel } from "./github-view.tsx";
import { SlackPanel } from "./slack-view.tsx";
import { deadline } from "./cooldown.ts";
import { useState, useEffect, useRef } from "react";
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import {
	ArrowBackIcon,
	type ThingSettingsProps,
	useHeld,
	useMe,
	type Held,
	useAction,
	ErrorLine,
} from "@earendil-works/pi-roam/v1/web";
import { Account, type AccountKind, type Reply, type Invite } from "./account.ts";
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
	const [page, open] = useState<Destination>();
	const [invites, setInvites] = useState<Invite[]>([]);
	const [reply, set] = useState<Reply>();
	const [loading, load] = useState(true);
	const [now, tick] = useState(Date.now);
	const until = deadline(reply?.status ?? "");
	const seconds = Math.max(0, Math.ceil((until - now) / 1000));
	const actions = useRef(action);
	useEffect(() => {
		actions.current = action;
	}, [action]);
	const { rooms } = held.plain;
	useEffect(() => {
		let ignore = false;
		void actions.current
			.overlap((ctx) => rooms({ room: "" }, ctx))
			.then((result) => {
				if (ignore) return;
				if (result.kind === "done") {
					set(result.value.account);
					setInvites(result.value.invites);
				}
				tick(Date.now());
				load(false);
			});
		return () => {
			ignore = true;
		};
	}, [rooms]);
	useEffect(() => {
		if (!until) return;
		const interval = setInterval(() => {
			tick(Date.now());
			if (Date.now() >= until) clearInterval(interval);
		}, 500);
		return () => clearInterval(interval);
	}, [until]);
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
	async function run(which: "login" | "inspect" | "logout" | "accept", room = "", title = "") {
		if (action.pending) return;
		const result = await action.run(async (ctx) => {
			if (which === "logout") return { account: await held.plain.logout({}, ctx), invites: [] };
			if (which === "login") {
				const account = await held.plain.login({ name, password: pwd, mode: create ? "create" : "login" }, ctx);
				if (!account.user) return { account, invites: [] };
			}
			if (which === "accept") return held.plain.accept({ room, user: reply?.user ?? "", name: title }, ctx);
			return rooms({ room }, ctx);
		});
		password("");
		confirm("");
		tick(Date.now());
		if (result.kind === "done") {
			if (!result.value.account.user || which === "login") open(undefined);
			set(result.value.account);
			setInvites(result.value.invites);
		}
	}
	if (loading) return <Text>正在恢復 Matrix 登入…</Text>;
	if (reply?.user && page?.kind === "agent")
		return <AgentView reply={reply} session={page.session} back={() => open(undefined)} />;
	if (reply?.user && !page)
		return (
			<>
				<FlowView rooms={reply.rooms.length} owner={reply.user === localOwner} open={open} />
				<ErrorLine text={action.error} />
			</>
		);
	const header =
		page && reply?.user ? (
			<div style={{ display: "flex", alignItems: "center", gap: 12 }}>
				<Button
					hierarchy="tertiary"
					iconStart={<ArrowBackIcon />}
					data-matrix-back={page.kind}
					pending={page.kind === "github" && action.pending}
					onClick={() => {
						if (page.kind === "github") {
							void run("inspect").then(() => open(undefined));
							return;
						}
						set({ ...reply, lines: [], status: "" });
						open(undefined);
					}}
				>
					返回
				</Button>
				<strong>{titles[page.kind]}</strong>
			</div>
		) : null;
	return (
		<Stack gap="medium" align="stretch">
			{reply?.user ? (
				<>
					{page?.kind === "github" && reply.user === localOwner ? (
						<GitHubPanel refreshing={action.pending} header={header} />
					) : (
						header
					)}
					{page?.kind === "slack" && reply.user === localOwner && <SlackPanel />}
					{page?.kind === "matrix" && (
						<Stack align="stretch" gap="small">
							<Text>{reply.user}</Text>
							<Button disabled={action.pending} onClick={() => run("inspect")}>
								重新整理聊天室
							</Button>
							{invites.length > 0 && (
								<Stack align="stretch" gap="small">
									<Text>待接受邀請（{invites.length}）</Text>
									<Text>加入不會自動授權 Agent。加入工作區空間也不會自動加入聊天室。</Text>
									{invites.map((r) => (
										<Stack key={r.id} align="stretch" gap="small">
											<div style={{ overflowWrap: "anywhere" }}>
												{r.space ? "工作區空間 · " : ""}
												{r.name}
											</div>
											<Button disabled={action.pending} onClick={() => run("accept", r.id, r.name)}>
												接受邀請
											</Button>
										</Stack>
									))}
								</Stack>
							)}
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
								登出 Matrix
							</Button>
						</Stack>
					)}
				</>
			) : (
				<>
					<strong>{create ? "建立本機 Matrix 帳號" : "先連接本機 Matrix"}</strong>
					<Text>
						{create
							? "首次設定請使用 owner 作為主帳號。"
							: "請用本機 Matrix 密碼，不是 Slack 密碼。登入後再選要連接的平台。"}
					</Text>
					{reply?.status && !until && <Text>{reply.status}</Text>}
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
						disabled={seconds > 0 || !name || !pwd || (create && (pwd !== again || pwd.length < 12))}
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
							if (!until) set(undefined);
						}}
					>
						{create ? "已有帳號？返回登入" : "第一次使用？建立本機帳號"}
					</Button>
				</>
			)}
			{(!reply?.user || page?.kind === "matrix") && (
				<>
					<ErrorLine text={action.error} />
					<output>
						{until
							? seconds
								? `登入次數已達上限，請等 ${seconds} 秒再試。`
								: "可以重新登入了。"
							: reply?.user
								? reply.status
								: ""}
					</output>
					{reply?.lines.map((line, i) => (
						<div key={i} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
							{line}
						</div>
					))}
				</>
			)}
		</Stack>
	);
}

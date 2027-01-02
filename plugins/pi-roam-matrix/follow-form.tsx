import { useGitHub } from "./github-view.tsx";
import { bridges, managementRoom } from "./bridges.ts";
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, type RequestFormProps, useAction, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { useState, useRef, useEffect } from "react";
import { matchesRoom } from "./subscriptions.ts";
import { Account } from "./account.ts";
import { Confirm } from "./confirmation.ts";
import type { Follow } from "./follow.ts";
type Props = RequestFormProps<Static<typeof Follow.input>, Static<typeof Follow.answer>>;
const none = [] as const;
const params = {};
export function FollowForm(form: Props) {
	const me = useMe();
	const enabled = me?.kind === "person" && me.owner && form.canAnswer && !!form.session && form.status === "open";
	const account = useHeld(Account, enabled ? params : undefined, none);
	const confirm = useHeld(Confirm, enabled ? params : undefined, none);
	if (!enabled) return null;
	if (account.kind !== "ready" || confirm.kind !== "ready") return <Text>正在確認可用的聊天室…</Text>;
	return <Choice key={form.request} form={form} account={account.held} confirm={confirm.held} />;
}
type Room = { id: string; name: string; invited: boolean };
function Choice({
	form,
	account,
	confirm,
}: {
	form: Props;
	account: Held<typeof Account>;
	confirm: Held<typeof Confirm>;
}) {
	const load = useAction(account),
		action = useAction(confirm);
	const ref = useRef(load);
	const [data, set] = useState<{ user: string; choices: Room[] }>();
	const [picked, pick] = useState<string>();
	const [message, show] = useState("");
	const { filters, conversation } = form.input;
	const github = useGitHub();
	const source = github.kind === "ready" ? github.held.data.view : undefined;
	const { rooms } = account.plain;
	useEffect(() => {
		ref.current = load;
	}, [load]);
	useEffect(() => {
		let live = true;
		void ref.current
			.overlap((ctx) => rooms({ room: "" }, ctx))
			.then((result) => {
				if (!live || result.kind !== "done") return;
				const { account: info, invites } = result.value;
				const choices = [
					...info.rooms
						.filter((r) => !bridges.some((b) => managementRoom(b.bot) === r.name))
						.map((r) => ({ ...r, invited: false })),
					...invites.filter((r) => !r.space).map((r) => ({ ...r, invited: true })),
				];
				set({ user: info.user, choices });
			});
		return () => {
			live = false;
		};
	}, [rooms]);
	const choices = data?.choices ?? [];
	const githubRequest = filters.room.trim().toLowerCase() === "github";
	const matches = choices.filter((r) =>
		githubRequest ? source?.enabled && source.room === r.id && !r.invited : matchesRoom(filters.room, r.id, r.name),
	);
	const room = picked ? choices.find((r) => r.id === picked) : matches.length === 1 ? matches[0] : undefined;
	const busy = form.refreshing || form.pending || action.pending;
	async function start() {
		const session = form.session;
		if (!data || !room || !session || busy) return;
		const result = await action.run((ctx) =>
			confirm.plain.follow(
				{
					session,
					conversation,
					filters: { ...filters, room: room.id },
					user: data.user,
					label: room.name,
					invited: room.invited,
				},
				ctx,
			),
		);
		if (result.kind !== "done") return;
		if (!result.value.ok) {
			show(result.value.status);
			return;
		}
		await form.answer({ room: room.id });
	}
	const condition =
		[
			filters.sender && `來自 ${filters.sender}`,
			filters.mentioned && "提到我",
			filters.keyword && `包含「${filters.keyword}」`,
		]
			.filter(Boolean)
			.join("、") || "全部新訊息";
	return (
		<Stack align="stretch" gap="small">
			{data ? (
				!data.user ? (
					<Text>請先登入 Matrix。</Text>
				) : githubRequest && !matches.length ? (
					<Text>
						{github.kind === "loading"
							? "正在確認 GitHub 通知房…"
							: "找不到已啟用的 GitHub 專用通知房。請先在 Matrix 確認 GitHub 來源。"}
					</Text>
				) : !choices.length ? (
					<Text>還沒有可用的聊天室。請先確認平台連線。</Text>
				) : (
					<>
						{matches.length === 1 ? (
							<strong style={{ overflowWrap: "anywhere" }}>{room?.name}</strong>
						) : (
							<label>
								選擇要追蹤的聊天室
								<select
									style={{ display: "block", width: "100%", font: "inherit" }}
									value={room?.id ?? ""}
									onChange={(e) => pick(e.currentTarget.value)}
								>
									<option value="">請選擇</option>
									{choices.map((r) => (
										<option value={r.id} key={r.id}>
											{r.name} · {r.id}
										</option>
									))}
								</select>
							</label>
						)}
						<div style={{ overflowWrap: "anywhere" }}>
							{condition} ·{" "}
							{filters.mode === "pending" ? "下次聊天再整理" : "有新訊息符合時喚醒 Agent（可能產生費用）"}
						</div>
						<Text>
							{room?.invited ? "會加入此聊天室。" : ""}允許這個對話的 Agent
							存取此聊天室並調整訂閱，內容可能送交模型並留在對話中。
							{source?.enabled && room && source.room === room.id && !room.invited
								? "專用 GitHub 通知房僅授權此對話，只有擁有者能讀取時可用，不必開啟「私人」。"
								: null}
						</Text>
						<Button disabled={busy || !room} onClick={start}>
							{room?.invited ? "加入並訂閱" : "確認訂閱"}
						</Button>
					</>
				)
			) : (
				<Text>正在查詢聊天室…</Text>
			)}
			<ErrorLine text={message || load.error || action.error} />
			<Button hierarchy="secondary" disabled={busy} onClick={() => form.decline()}>
				取消
			</Button>
		</Stack>
	);
}

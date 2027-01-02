import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, RolePlaces, type Context } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, type Held, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import type { Reply } from "./account.ts";
import { Grants, type GrantView } from "./grants.ts";

const sessions = { under: PI_WORKSPACE, kind: SessionWorkspace.name, containers: false, makes: "", activity: true };
const list = ["list"] as const;
const none = [] as const;
const style = { display: "block", width: "100%", font: "inherit", minHeight: 40 };

export function GrantsPanel({ reply, session }: { reply: Reply; session?: string }) {
	const hold = useHeld(Grants, {}, none);
	if (hold.kind !== "ready") return <Text>{hold.kind === "loading" ? "載入中…" : "無法管理授權"}</Text>;
	return <Form reply={reply} held={hold.held} initial={session} />;
}
function Form({ reply, held, initial }: { reply: Reply; held: Held<typeof Grants>; initial?: string }) {
	const places = useHeld(RolePlaces, sessions, list);
	const action = useAction(held);
	const actions = useRef(action);
	const [view, show] = useState<GrantView>();
	const [room, pickRoom] = useState("");
	const [session, pickSession] = useState(initial ?? "");
	const [choice, wake] = useState<boolean>();
	const { inspect, allow, revoke } = held.plain;
	const { user, rooms } = reply;
	useEffect(() => {
		actions.current = action;
	}, [action]);
	useEffect(() => {
		let ignore = false;
		void actions.current
			.overlap((ctx) => inspect({ user }, ctx))
			.then((result) => {
				if (!ignore && result.kind === "done") show(result.value);
			});
		return () => {
			ignore = true;
		};
	}, [inspect, user]);
	async function change(call: (ctx: Context) => Promise<GrantView>) {
		const result = await action.run(call);
		if (result.kind === "done") {
			show(result.value);
			wake(undefined);
		}
	}
	const rows = places.kind === "ready" ? places.held.data.list.rows.filter((r) => r.role === "admin") : [];
	rows.sort((a, b) => (b.activity?.touchedAt ?? 0) - (a.activity?.touchedAt ?? 0));
	const account = view?.account ?? "";
	const selected = rooms.find((r) => r.id === room);
	const target = rows.find((r) => r.workspace === session);
	const existing = view?.grants.find((g) => g.room === room && g.session === session);
	const allowWake = choice ?? existing?.allowWake ?? false;
	function save() {
		if (!selected || !target) return;
		const request = { account, session, room, label: selected.name, allowWake, id: existing?.id ?? "" };
		return change((ctx) => allow(request, ctx));
	}
	return (
		<Stack align="stretch" gap="small">
			<Text>
				已信任的工作區無須逐一授權。以下管理各對話的額外授權。一般聊天室需要私人對話；專用 GitHub
				通知房允許只有擁有者能讀取的對話。主 Agent
				可訂閱此聊天室的訊息，內容可能送交模型並留在對話中。撤銷單一授權不會關閉整個工作區的信任。
			</Text>
			{account &&
				rooms.length > 0 &&
				(rows.length ? (
					<>
						<label>
							已加入的 Matrix 聊天室
							<select
								style={style}
								value={selected?.id ?? ""}
								onChange={(e) => {
									pickRoom(e.currentTarget.value);
									wake(undefined);
								}}
							>
								<option value="">選擇聊天室</option>
								{rooms.map((r) => (
									<option key={r.id} value={r.id}>
										{r.name} · {r.id}
									</option>
								))}
							</select>
						</label>
						<label>
							工作階段（僅限擁有者可讀）
							<select
								style={style}
								value={target?.workspace ?? ""}
								onChange={(e) => {
									pickSession(e.currentTarget.value);
									wake(undefined);
								}}
							>
								<option value="">選擇工作階段</option>
								{rows.map((r) => (
									<option key={r.workspace} value={r.workspace}>
										{r.path.map((part) => part.name).join(" / ")} · {r.workspace}
									</option>
								))}
							</select>
						</label>
						{selected && target && (
							<div style={{ overflowWrap: "anywhere" }}>
								{selected.name}（{room}） → {target.name}（{session}）
							</div>
						)}
						<label>
							<input type="checkbox" checked={allowWake} onChange={(e) => wake(e.currentTarget.checked)} />
							允許符合條件的訊息喚醒主 Agent（可能產生模型費用）
						</label>
						{existing && <Text>變更授權會清除原有訂閱及待處理訊息，需重新訂閱。</Text>}
						<Button
							disabled={action.pending || !selected || !target || existing?.allowWake === allowWake}
							onClick={save}
						>
							{existing ? "變更授權" : "新增授權"}
						</Button>
					</>
				) : (
					<Text>{places.kind === "loading" ? "載入工作階段中…" : "找不到可選的工作階段。"}</Text>
				))}
			<ErrorLine text={action.error} />
			<output>{view?.status}</output>
			{account && <Text>手動授權（{view?.grants.length}）</Text>}
			{view?.grants.map((g) => (
				<div key={g.id} style={{ overflowWrap: "anywhere" }}>
					<div>
						{rooms.find((r) => r.id === g.room)?.name ?? g.label}（{g.room}） →{" "}
						{rows.find((r) => r.workspace === g.session)?.name}（{g.session}）
					</div>
					<div>{g.allowWake ? "允許喚醒" : "不喚醒"}</div>
					<Button
						disabled={action.pending}
						hierarchy="secondary"
						onClick={() => change((ctx) => revoke({ account, id: g.id }, ctx))}
					>
						撤銷授權
					</Button>
				</div>
			))}
		</Stack>
	);
}

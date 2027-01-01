import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type Held, useHeld, useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { WorkspaceAccess, type WorkspaceAccessView } from "./workspace-access.ts";
const none = [] as const;
export function WorkspaceSettings() {
	const state = useHeld(WorkspaceAccess, {}, none);
	if (state.kind !== "ready")
		return <Text>{state.kind === "loading" ? "檢查工作區…" : "暫時無法讀取工作區設定"}</Text>;
	return <Controls held={state.held} />;
}
function Controls({ held }: { held: Held<typeof WorkspaceAccess> }) {
	const action = useAction(held);
	const { inspect, change } = held.plain;
	const [view, set] = useState<WorkspaceAccessView>();
	const [choice, pick] = useState<string>();
	const ref = useRef(action);
	useEffect(() => {
		ref.current = action;
	}, [action]);
	useEffect(() => {
		let live = true;
		void ref.current
			.overlap((ctx) => inspect({}, ctx))
			.then((r) => {
				if (live && r.kind === "done") set(r.value);
			});
		return () => {
			live = false;
		};
	}, [inspect]);
	if (!view) return action.error ? <ErrorLine text={action.error} /> : <Text>檢查工作區…</Text>;
	const { selected, accounts, status } = view;
	if (!accounts.length && !selected && !status) return null;
	const account = accounts.find((a) => a.login === (choice ?? selected));
	const enabled = !!selected;
	async function save() {
		if (!choice || action.pending) return;
		const result = await action.run((ctx) => change({ login: choice, enable: !enabled }, ctx));
		if (result.kind === "done") {
			set(result.value);
			pick(undefined);
		}
	}
	return (
		<Stack align="stretch" gap="small">
			<strong>Agent 存取範圍</strong>
			{choice ? (
				<>
					<Text>
						{enabled
							? `停止信任 ${account?.name ?? "目前的工作區"}？工作區訂閱與待處理項目將移除；個別授權、已加入的聊天室和既有對話不會刪除。`
							: `信任 ${account?.name}？所有現在與未來僅你能讀取的對話，其主 Agent 都能讀取已橋接的頻道與私訊，包含日後新增的聊天室。內容可能送至模型，並可自動喚醒產生費用。`}
					</Text>
					<Button disabled={action.pending} onClick={save}>
						{enabled ? "確認停用" : "確認信任"}
					</Button>
					<Button hierarchy="tertiary" disabled={action.pending} onClick={() => pick(undefined)}>
						取消
					</Button>
				</>
			) : enabled ? (
				<>
					<Text>
						{account?.name ?? "已設定的工作區"} · 已信任，無須逐一授權。
						{account && `直接在對話裡說：「幫我留意 ${account.name} 提到我的訊息。」`}
					</Text>
					<Button hierarchy="secondary" onClick={() => pick(selected)}>
						停用工作區信任
					</Button>
				</>
			) : (
				<>
					{accounts.length > 0 && <Text>預設逐一確認聊天室。若要一次訂閱整個工作區，可選擇信任。</Text>}
					{accounts.map((a) => (
						<Button key={a.login} hierarchy="secondary" onClick={() => pick(a.login)}>
							信任 {a.name}
							{accounts.some((b) => b !== a && a.name === b.name) ? ` · ${a.login}` : ""}
						</Button>
					))}
				</>
			)}
			{status && <Text>{status}</Text>}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

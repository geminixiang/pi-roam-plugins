import { randomUUID } from "node:crypto";
import { link, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { type Context, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { origin } from "./account-server.ts";
import { localOwner } from "./bridges.ts";
import { matchesPolicy } from "./slack-bridge.ts";
import { login, matrixServices } from "./grants-server.ts";
import type { Answer } from "./slack-flow.ts";
import { provision } from "./slack-server.ts";
import { policy } from "./trust-store.ts";
import type { Policy } from "./trust.ts";
import { WorkspaceAccess, type WorkspaceAccessView } from "./workspace-access.ts";

const failed = (status: string): WorkspaceAccessView => ({ selected: "", accounts: [], status });
const unavailable = "請重新確認本機 Matrix owner 的登入狀態。";
function configuration(account: WorkspaceAccessView["accounts"][number]): Policy {
	return { ...account, team: account.login.split("-")[0], user: localOwner };
}

function connected(logins: Answer["logins"]): WorkspaceAccessView["accounts"] {
	const accounts: WorkspaceAccessView["accounts"] = [];
	for (const entry of logins ?? []) {
		if (entry?.state?.state_event !== "CONNECTED" || typeof entry.id !== "string") continue;
		const label = typeof entry.name === "string" && /^([a-z0-9][a-z0-9_-]*) - [^\s@]+@[^\s@]+$/i.exec(entry.name);
		if (!label || logins?.filter((other) => other?.id === entry.id).length !== 1) continue;
		const account = { login: entry.id, name: label[1].toLowerCase() };
		if (matchesPolicy(configuration(account))) accounts.push(account);
	}
	return accounts;
}

async function create(path: string, config: Policy) {
	const temp = `${path}.${randomUUID()}`;
	const file = await open(temp, "wx", 0o600);
	try {
		await file.writeFile(JSON.stringify({ ...config, generation: randomUUID() }));
		await file.sync();
		await link(temp, path);
	} finally {
		await file.close();
		await unlink(temp);
	}
}

export function serveWorkspaceAccess(host: FacetHost<PiRoamPrincipal>, services = { ...matrixServices, provision }) {
	let changing = false;
	host.serve(
		WorkspaceAccess,
		(_params, principal, _grant, self) => {
			if (principal.kind !== "person") throw Error("Owner required");
			const person = principal.person;
			const current = login(self, services);
			const things = self.get(Things, {});
			const runtime = self.registry(ServerRuntime);
			async function view(ctx: Context, change?: { login: string; enable: boolean }): Promise<WorkspaceAccessView> {
				const path = join(runtime.value.dataDir, "matrix-trust.json");
				let status = unavailable;
				try {
					const auth = await current(person, ctx);
					if (auth.user !== localOwner || !auth.token) return failed(unavailable);
					const read = services.localReader(origin, auth.ca);
					const me = await read(new URL("/_matrix/client/v3/account/whoami", origin), {
						method: "GET",
						redirect: "error",
						headers: { Authorization: `Bearer ${auth.token}` },
						signal: AbortSignal.timeout(6000),
					});
					if (!me.ok || (await me.json()).user_id !== localOwner) return failed(unavailable);
					const accounts = await services
						.provision("whoami")
						.then(({ logins }) => connected(logins))
						.catch(() => null);
					const latest = await current(person, ctx);
					if (
						latest.user !== localOwner ||
						latest.account !== auth.account ||
						latest.token !== auth.token ||
						(await things.owner({}, ctx)) !== person
					)
						return failed(unavailable);
					status = "無法確認工作區信任設定，請重新整理。";
					const selected = (await policy(path))?.login ?? "";
					const reply = (message: string, value = selected) => ({
						selected: value,
						accounts: accounts ?? [],
						status: message,
					});
					if (!change) return reply(accounts ? "" : "無法確認 Slack 連線，請稍後重試。");
					ctx.abortSignal?.throwIfAborted();
					if (!change.login) return reply("請選擇有效的 Slack 登入。");
					if (!change.enable) {
						if (change.login !== selected) return reply("選取的工作區已變更，請重新確認。");
						await unlink(path);
						return reply("已關閉工作區信任。", "");
					}
					if (selected) return reply("已有信任的工作區。請先關閉再選擇其他工作區。");
					const account = accounts?.find((a) => a.login === change.login);
					if (!account) return reply("無法確認所選的 Slack 登入，請重新整理。");
					await create(path, configuration(account));
					return reply("已信任此工作區。", account.login);
				} catch {
					ctx.abortSignal?.throwIfAborted();
					return failed(status);
				}
			}
			return {
				inspect: (_, ctx) => view(ctx),
				change: async (args, ctx) => {
					if (changing) return { selected: "", accounts: [], status: "正在變更設定，請稍後重新整理。" };
					changing = true;
					try {
						return await view(ctx, args);
					} finally {
						changing = false;
					}
				},
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}

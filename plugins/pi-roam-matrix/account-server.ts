import { Slack } from "./slack.ts";
import { provision } from "./slack-server.ts";
import { result as slackResult, slackFlow } from "./slack-flow.ts";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { request } from "node:https";
import {
	method,
	obj,
	nul,
	union,
	ThingId,
	str,
	until,
	type Context,
	type FacetHost,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { matrix } from "./plugin.ts";
import { delayMs, waitStatus } from "./cooldown.ts";
import { OneThing, admitOwner, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Account, AccountKind, type Reply } from "./account.ts";
import { client } from "./client.ts";
import { localReader } from "./local.ts";
const sessions = matrix.table("owner-credentials", {
	version: 1,
	columns: { person: str(), thing: ThingId, token: str() },
	key: ["person"],
});
const handleRow = obj({ thing: ThingId, token: str() });
const store = matrix.local("stored-session", {
	version: 1,
	params: {},
	members: {
		load: method(obj({ person: str() }), union([handleRow, nul()])),
		save: method(obj({ person: str(), thing: ThingId, token: str() }), nul()),
		drop: method(obj({ person: str() }), nul()),
	},
});
class RateLimited extends Error {
	readonly ms: number;
	constructor(ms: number) {
		super("Rate limited");
		this.ms = ms;
	}
}
class InvalidSession extends Error {}
const origin = "https://127.0.0.1:18008";
const empty = (status: string): Reply => ({ status, user: "", rooms: [], lines: [] });
const cert = () => readFile(join(homedir(), ".local/share/pi-matrix/local.crt"), "utf8");
function post(ca: string, path: "login" | "logout", body: object, token?: string) {
	return new Promise<{ access_token?: string; user_id?: string }>((resolve, reject) => {
		const req = request(
			origin + "/_matrix/client/v3/" + path,
			{
				agent: false,
				ca,
				method: "POST",
				signal: AbortSignal.timeout(12000),
				headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
			},
			(res) => {
				let raw = "";
				res.on("error", reject);
				res.on("data", (d) => {
					raw += d;
				});
				res.on("end", () => {
					if (res.statusCode !== 200) {
						reject(
							res.statusCode === 429
								? new RateLimited(delayMs(raw, res.headers["retry-after"]))
								: path === "logout" && res.statusCode === 401
									? new InvalidSession()
									: Error("Matrix refused"),
						);
						return;
					}
					try {
						resolve(JSON.parse(raw));
					} catch {
						reject(Error("Invalid response"));
					}
				});
			},
		);
		req.on("error", reject);
		req.end(JSON.stringify(body));
	});
}
function register(name: string, password: string) {
	return new Promise<boolean>((resolve) => {
		const child = execFile(
			"/opt/homebrew/bin/docker",
			[
				"--context",
				"colima-pi-matrix",
				"exec",
				"-i",
				"synapse",
				"register_new_matrix_user",
				"-c",
				"/data/homeserver.yaml",
				"-u",
				name,
				"--no-admin",
				"--password-file",
				"/dev/stdin",
				"http://localhost:8008",
			],
			{ timeout: 20000 },
			(error) => resolve(!error),
		);
		child.stdin?.on("error", () => resolve(false));
		child.stdin?.end(password + "\n");
	});
}
export function validName(name: string) {
	return /^[a-z0-9][a-z0-9._-]{0,59}$/.test(name) && name !== "slackbot";
}
export function serveAccounts(host: FacetHost<PiRoamPrincipal>) {
	thingServer(host, AccountKind, { implement: () => ({}) });
	host.serve(store, (_params, self) => {
		const table = self.table(sessions);
		return {
			load: ({ person }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(table, { person });
					return row ? { thing: row.thing, token: row.token } : null;
				}, ctx),
			save: (row, ctx) =>
				self.tx((tx) => {
					tx.put(table, row);
					return null;
				}, ctx),
			drop: ({ person }, ctx) =>
				self.tx((tx) => {
					tx.delete(table, { person });
					return null;
				}, ctx),
		};
	});
	let locked = false;
	let retryAt = 0;
	const flows = new Map<string, ReturnType<typeof slackFlow>>();
	host.serve(
		Slack,
		(_params, principal, _grant, self) => {
			if (principal.kind !== "person") throw Error("Owner required");
			const person = principal.person;
			const rows = self.get(store, {});
			const secrets = self.get(Secrets, {});
			return {
				change: async (q, ctx) => {
					const row = await rows.load({ person }, ctx);
					if (!row) return slackResult("請先登入 Matrix", "error");
					const valid = await withSecret(
						secrets,
						{ thing: row.thing, token: row.token },
						async (bytes) => {
							const auth = JSON.parse(new TextDecoder().decode(bytes));
							if (auth.user !== "@owner:matrix.localhost") return false;
							const read = localReader(origin, await cert());
							const me = await read(new URL("/_matrix/client/v3/account/whoami", origin), {
								method: "GET",
								redirect: "error",
								headers: { Authorization: `Bearer ${auth.token}` },
								signal: AbortSignal.timeout(12000),
							});
							return (await me.json()).user_id === auth.user;
						},
						ctx,
					).catch(() => false);
					if (!valid) return slackResult("請重新確認本機 Matrix owner 的登入狀態。", "error");
					let flow = flows.get(person);
					if (!flow) {
						flow = slackFlow(provision);
						flows.set(person, flow);
					}
					return flow.change(q);
				},
			};
		},
		{ admit: admitOwner, untraced: true },
	);
	host.serve(
		Account,
		(_params, principal, _grant, self) => {
			if (principal.kind !== "person") throw Error("Owner required");
			const person = principal.person;
			const rows = self.get(store, {});
			const secrets = self.get(Secrets, {});
			const account = self.get(OneThing, { kind: AccountKind.name });
			async function record(ctx: Context) {
				return rows.load({ person }, ctx);
			}
			async function forget(ctx: Context) {
				const pending = flows.get(person);
				flows.delete(person);
				if (pending) await pending.cancel();
				const row = await record(ctx);
				if (!row) return;
				await rows.drop({ person }, ctx);
				await secrets.remove({ thing: row.thing, token: row.token }, ctx);
			}
			async function saved(ctx: Context) {
				const row = await record(ctx);
				if (!row) return;
				const value = await withSecret(
					secrets,
					{ thing: row.thing, token: row.token },
					(bytes) => JSON.parse(new TextDecoder().decode(bytes)) as { user: string; token: string },
					ctx,
				);
				return { ...value, ca: await cert() };
			}
			async function persist(ctx: Context, user: string, token: string) {
				const thing = await until(account.thing, (id) => id !== "", ctx);
				const value = new TextEncoder().encode(JSON.stringify({ user, token }));
				try {
					const handle = await secrets.put({ thing, value }, ctx);
					try {
						await rows.save({ person, thing, token: handle }, ctx);
					} catch (error) {
						await secrets.remove({ thing, token: handle }, ctx);
						throw error;
					}
				} finally {
					value.fill(0);
				}
			}
			const guard = async (ctx: Context, fn: () => Promise<Reply>) => {
				if (locked) return empty("請等目前的操作完成，再點重新整理");
				locked = true;
				try {
					return await fn();
				} catch (error) {
					if (error instanceof RateLimited) {
						retryAt = Date.now() + error.ms;
						return error.ms ? empty(waitStatus(retryAt)) : empty("Matrix 暫時限制登入次數，請稍後再試");
					}
					if (error instanceof InvalidSession || (error instanceof Error && error.message === "Matrix HTTP 401")) {
						await forget(ctx);
						return empty("Matrix 登入已過期，請重新登入");
					}
					return empty("操作失敗，請確認 Matrix 服務、帳號或保險庫。暫時斷線不會清除登入。");
				} finally {
					locked = false;
				}
			};
			async function view(ctx: Context, room: string) {
				const active = await saved(ctx);
				if (!active) return empty(retryAt > Date.now() ? waitStatus(retryAt) : "");
				const { token, user, ca } = active;
				const get = localReader(origin, ca);
				const url = new URL("/_matrix/client/v3/sync", origin);
				const none = { types: [] };
				url.searchParams.set(
					"filter",
					JSON.stringify({
						presence: none,
						account_data: none,
						room: {
							timeline: none,
							account_data: none,
							ephemeral: none,
							state: {
								types: ["m.room.name", "m.room.canonical_alias", "m.room.member"],
								lazy_load_members: false,
							},
						},
					}),
				);
				url.searchParams.set("set_presence", "offline");
				const res = await get(url, {
					method: "GET",
					redirect: "error",
					headers: { Authorization: "Bearer " + token },
					signal: AbortSignal.timeout(15000),
				});
				const data = await res.json();
				const rooms = Object.keys(data.rooms?.join ?? {}).map((id, index) => {
					const events: {
						state_key?: string;
						type?: string;
						content?: { name?: string; alias?: string; membership?: string };
					}[] = data.rooms.join[id].state?.events ?? [];
					const n =
						events.find((e) => e.content?.name)?.content?.name ??
						events.find((e) => e.content?.alias)?.content?.alias ??
						(events.some(
							(e) =>
								e.type === "m.room.member" &&
								e.state_key === "@slackbot:matrix.localhost" &&
								e.content?.membership === "join",
						)
							? "Slack Bridge 管理聊天室"
							: id);
					return { id, name: typeof n === "string" && n !== id ? n : `未命名聊天室 ${index + 1}` };
				});
				const lines: string[] = [];
				if (room && rooms.some((r) => r.id === room)) {
					const reader = client({ origin, user, token, rooms: [room], session: "owner" }, "owner", get);
					for (const e of await reader.read(room))
						lines.push(`${e.sender}：${"encrypted" in e ? "[加密訊息]" : e.body}`);
				}
				return {
					user,
					rooms,
					lines,
					status: room ? "最近 30 個事件中的文字訊息" : "",
				};
			}
			return {
				login: ({ mode, name, password }, ctx) =>
					guard(ctx, async () => {
						if (await record(ctx)) return view(ctx, "");
						if (retryAt > Date.now()) return empty(waitStatus(retryAt));
						if (!validName(name)) return empty("帳號限小寫英文、數字及 . _ -，以英數開頭");
						const ca = await cert();

						if (mode === "create") {
							if (password.length < 12 || password.trim() !== password || /[\r\n\0]/.test(password))
								return empty("新密碼至少 12 字，開頭結尾不可有空白");
							if (!(await register(name, password)))
								return empty("建立失敗，可能帳號已存在。請改用登入或檢查本機服務。");
						}
						const result = await post(ca, "login", {
							type: "m.login.password",
							identifier: { type: "m.id.user", user: name },
							password,
							initial_device_display_name: "Pi Roam Matrix",
						});
						if (!result.access_token || !result.user_id) return empty("無法登入");
						try {
							await persist(ctx, result.user_id, result.access_token);
						} catch {
							await post(ca, "logout", {}, result.access_token).catch(() => undefined);
							return empty("無法保存登入，請確認 Roam 保險庫可用");
						}
						retryAt = 0;
						return view(ctx, "");
					}),
				inspect: ({ room }, ctx) => guard(ctx, () => view(ctx, room)),
				logout: (_args, ctx) =>
					guard(ctx, async () => {
						const active = await saved(ctx);
						if (active) await post(active.ca, "logout", {}, active.token);
						await forget(ctx);
						return empty("已登出");
					}),
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}

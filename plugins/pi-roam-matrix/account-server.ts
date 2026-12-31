import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { request } from "node:https";
import { type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Account, AccountKind, type Reply } from "./account.ts";
import { client } from "./client.ts";
import { localReader } from "./local.ts";
class RateLimited extends Error {}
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
						reject(res.statusCode === 429 ? new RateLimited() : Error("Matrix refused"));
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
	host.serve(
		Account,
		(_params, _principal, _grant, self) => {
			let active: { user: string; token: string; ca: string } | undefined;
			let closed = false,
				busy = false;
			const clear = async () => {
				const old = active;
				if (!old) return;
				await post(old.ca, "logout", {}, old.token);
				active = undefined;
			};
			self.open(
				async () => true,
				async () => {
					closed = true;
					await clear().catch(() => undefined);
				},
			);
			const guard = async (fn: () => Promise<Reply>) => {
				if (busy) return empty("請等目前的操作完成");
				busy = true;
				try {
					return await fn();
				} catch (error) {
					if (error instanceof RateLimited) return empty("Matrix 暫時限制登入次數，請稍後再試，不需重設密碼");
					return empty("連線失敗，請確認本機服務及帳號密碼後重試");
				} finally {
					busy = false;
				}
			};
			async function view(room: string): Promise<Reply> {
				if (!active) return empty("請先登入 Matrix");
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
				const rooms = Object.keys(data.rooms?.join ?? {}).map((id) => {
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
							? "Slack Bridge · " + id
							: id);
					return { id, name: typeof n === "string" ? n : id };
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
					status: room ? "最近 30 個事件中的文字訊息" : "已登入 Matrix，這不代表已登入 Slack",
				};
			}
			return {
				login: ({ mode, name, password }) =>
					guard(async () => {
						if (active) await clear();
						if (!validName(name)) return empty("帳號限小寫英文、數字及 . _ -，以英數開頭");
						const ca = await cert();
						if (closed) return empty("已關閉");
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
						active = { token: result.access_token, user: result.user_id, ca };
						if (closed) {
							await clear();
							return empty("已關閉");
						}
						return view("");
					}),
				inspect: ({ room }) => guard(() => view(room)),
				logout: () =>
					guard(async () => {
						await clear();
						return empty("已登出");
					}),
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}

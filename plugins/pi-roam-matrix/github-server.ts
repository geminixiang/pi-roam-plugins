import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
	bool,
	contribute,
	evolve,
	int,
	invalid,
	method,
	nul,
	obj,
	PersonId,
	query,
	str,
	until,
	type Context,
	type Ctx,
	type FacetHost,
	type PiRoamPrincipal,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, Things } from "@earendil-works/pi-roam/v1/server";
import { localOwner } from "./bridges.ts";
import { login } from "./grants-server.ts";
import { GitHubSource, SourceView } from "./github.ts";
import { matrix } from "./plugin.ts";
import { notice } from "./github-notice.ts";
import { ensureRoom, sendNotice } from "./github-room.ts";
import { subscribe, ack, pull, remove, probe } from "./github-source.ts";

const fields = {
	id: str(),
	tag: str(),
	person: PersonId,
	account: str(),
	room: str(),
	subscription: str(),
	stage: str<"off" | "starting" | "live" | "removing">(),
	last: int(),
	delivered: str(),
};
const record = obj(fields);
type Config = Static<typeof record>;
const settings = matrix.table("github-settings", { version: 1, columns: fields, key: ["id"] });
const row = { id: "github" };
const SourceV1 = matrix.local("github-ingress", {
	version: 1,
	params: {},
	members: { view: SourceView, change: method(obj({ person: PersonId, enabled: bool() }), nul()) },
});
const Source = evolve(SourceV1, (edit) => edit.addMethod("binding", obj({}), obj({ room: str(), account: str() })));
export type GitHubBinding = (ctx: Ctx<PiRoamPrincipal>) => Promise<{ room: string; account: string }>;
export const githubBinding: GitHubBinding = async (ctx) => (await ctx.get(Source, {})).binding({}, ctx);
const services = { login, ensureRoom, sendNotice, subscribe, pull, ack, remove, probe };
const disabled: SourceView = { enabled: false, room: "", phase: "off", last: 0, error: "" };
export function serveGitHub(host: FacetHost<PiRoamPrincipal>, api = services) {
	host.serve(
		Source,
		(_, self) => {
			const db = self.table(settings);
			const config = self.query(db, query(settings), 1);
			const view = self.writable<SourceView>(disabled);
			const owner = self.get(Things, {});
			const current = api.login(self);
			let run: AbortController | undefined;
			async function auth(person: PersonId, ctx: Context) {
				if ((await owner.owner({}, ctx)) !== person) throw invalid("args", "僅限 Pi 擁有者。");
				const credentials = await current(person, ctx);
				if (credentials.user !== localOwner) throw invalid("args", "請先登入本機 Matrix 擁有者帳號。");
				return credentials;
			}
			async function change({ person, enabled }: { person: PersonId; enabled: boolean }, ctx: Context) {
				const account = enabled ? (await auth(person, ctx)).account : "";
				const changed = await self.tx(async (tx) => {
					const old = await tx.get(db, row);
					if (enabled) {
						if (old && old.stage !== "off") throw invalid("args", "請先停用原本的來源。");
						const keep = old?.person === person ? old : undefined;
						tx.put(db, {
							...row,
							person,
							account,
							tag: keep?.tag ?? randomUUID(),
							subscription: "matrix-github-" + randomUUID(),
							stage: "starting",
							room: keep?.room ?? "",
							last: keep?.last ?? 0,
							delivered: "",
						});
					} else {
						if (!old || old.stage === "off" || old.stage === "removing") return false;
						tx.put(db, { ...old, stage: "removing" });
					}
					return true;
				}, ctx);
				if (changed && !enabled) run?.abort();
				return null;
			}
			async function processSource(start: Config, ctx: Context, signal: AbortSignal) {
				let state = start;
				function status(phase: SourceView["phase"], error = "") {
					signal.throwIfAborted();
					view.set({
						phase,
						error,
						enabled: state.stage !== "removing" && state.stage !== "off",
						room: state.room,
						last: state.last,
					});
				}
				async function commit(patch: Partial<Config>) {
					signal.throwIfAborted();
					const next = { ...state, ...patch };
					await self.tx(async (tx) => {
						const stored = await tx.get(db, row);
						if (stored?.subscription !== state.subscription || stored.stage !== state.stage)
							throw Error("Changed source");
						tx.put(db, next);
					}, ctx);
					state = next;
				}
				let problem = "";
				async function identity() {
					problem = "Matrix 登入已變更或無法驗證。請停用後重新啟用。";
					const credentials = await auth(state.person, ctx);
					if (credentials.account !== state.account) throw Error("Changed account");
					signal.throwIfAborted();
					return credentials;
				}
				const upstream = "無法讀取本機 mgrd 的 GitHub 訂閱。請檢查服務與訂閱狀態。";
				const destination = "無法確認 GitHub 私人聊天室或發送失敗，未略過通知。";
				let retry = 1000;
				while (!signal.aborted) {
					try {
						if (state.stage === "removing") {
							status("stopping");
							problem = "已停止傳送，等待 mgrd 移除專用訂閱。";
							await api.remove(state.subscription, signal);
							await commit({ stage: "off", subscription: "", account: "", delivered: "" });
							status("off");
							return;
						}
						if (state.stage === "starting") {
							status("starting");
							await identity();
							problem = upstream;
							if (!(await api.probe(signal))) throw Error("No mgrd");
							await api.subscribe(state.subscription, signal);
							const credentials = await identity();
							problem = destination;
							const room = await api.ensureRoom(credentials, state.tag, signal);
							if (state.room && room !== state.room) throw Error("Room changed");
							await commit({ room, stage: "live" });
						}
						await identity();
						status("waiting");
						problem = upstream;
						const batch = await api.pull(state.subscription, signal);
						for (const { seq, event } of batch) {
							signal.throwIfAborted();
							problem = "GitHub 通知格式不符，已暫停這筆投遞。";
							const { txn, content } = notice(state.room, event);
							if (state.delivered !== txn) {
								const credentials = await identity();
								status("sending");
								problem = destination;
								await api.sendNotice(credentials, state.tag, state.room, txn, content, signal);
								await commit({ last: Date.now(), delivered: txn });
							}
							signal.throwIfAborted();
							problem = upstream;
							await api.ack(state.subscription, seq, signal);
							retry = 1000;
						}
					} catch {
						if (signal.aborted) return;
						status("error", problem);
						await delay(retry, undefined, { signal }).catch(() => {});
						retry = Math.min(retry * 2, 60000);
					}
				}
			}
			self.onLive(async (ctx) => {
				for (;;) {
					const rows = await until(config, (items) => !!items[0] && items[0].stage !== "off", ctx);
					run = new AbortController();
					const signal = ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, run.signal]) : run.signal;
					await processSource(rows[0], ctx, signal);
					ctx.abortSignal?.throwIfAborted();
				}
			});
			return {
				view: self.derive([view], ([state]) => state),
				change,
				binding: (_args, ctx) =>
					self.tx(async (tx) => {
						const state = await tx.get(db, row);
						return state?.stage === "live"
							? { room: state.room, account: state.account }
							: { room: "", account: "" };
					}, ctx),
			};
		},
		{ untraced: true, accepts: { 1: {} } },
	);
	contribute(host, matrix.id("github-forwarder"), (self) => {
		self.get(Source, {});
	});
	host.serve(
		GitHubSource,
		(_, principal, _grant, self) => {
			if (principal.kind !== "person") throw Error("Owner required");
			const source = self.get(Source, {});
			return {
				view: self.derive([source.view], ([value]) => value),
				change: ({ enabled }, ctx) => source.change({ enabled, person: principal.person }, ctx),
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}

import type { GitHubBinding } from "./github-server.ts";
import { createHash, randomUUID } from "node:crypto";
import {
	arr,
	bool,
	type Context,
	type FacetHost,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	query,
	type Self,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, callerKey, OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { access } from "./access.ts";
import { credentials, origin, store } from "./account-server.ts";
import { client } from "./client.ts";
import { type Grant, grantFields, Grants } from "./grants.ts";
import { localReader } from "./local.ts";
import { matrix } from "./plugin.ts";

export type { Grant } from "./grants.ts";

const fields = { person: PersonId, ...grantFields };
const entry = obj(fields);
type Entry = Static<typeof entry>;
const permissions = matrix.table("subscription-grants", {
	version: 1,
	columns: fields,
	key: ["account", "session", "room"],
});
export const records = matrix.local("room-permission-store", {
	version: 1,
	params: {},
	members: {
		active: method(obj({}), arr(entry)),
		change: method(obj({ ...fields, remove: bool() }), bool()),
	},
});

function accountOf(person: string, token: string) {
	return createHash("sha256")
		.update(JSON.stringify([person, token]))
		.digest("hex");
}

export const matrixServices = { credentials, localReader };

export function login(self: Pick<Self<PiRoamPrincipal>, "get">, services: typeof matrixServices = matrixServices) {
	const sessions = self.get(store, {});
	const secrets = self.get(Secrets, {});
	return async (person: PersonId, ctx: Context) => {
		const row = await sessions.load({ person }, ctx);
		if (!row) throw Error("Matrix login required");
		return { account: accountOf(person, row.token), ...(await services.credentials(secrets, row, ctx)) };
	};
}

export async function verified(
	services: typeof matrixServices,
	auth: Awaited<ReturnType<typeof credentials>>,
	session: string,
	rooms: string[],
) {
	const { user, token, ca } = auth;
	const read = client({ user, token, origin, session, rooms }, session, services.localReader(origin, ca));
	const check = await read.verify();
	if (check.joined !== check.configured) throw Error("Matrix room not joined");
	return read;
}

function authorized(active: Grant[], grant: Grant, rooms: string[]) {
	return (
		active.some(
			(g) =>
				g.id === grant.id &&
				g.account === grant.account &&
				g.room === grant.room &&
				g.session === grant.session &&
				g.allowWake === grant.allowWake,
		) &&
		rooms.length > 0 &&
		rooms.every((room) => active.some((g) => g.account === grant.account && g.room === room))
	);
}

export function grants(self: Pick<Self<PiRoamPrincipal>, "get">, services = matrixServices) {
	const db = self.get(records, {});
	const current = login(self, services);
	return {
		async list(ctx: Context): Promise<Grant[]> {
			return (await db.active({}, ctx)).map(({ person: _owner, ...grant }) => grant);
		},
		async reader(grant: Grant, rooms: string[], ctx: Context) {
			const scope = [...rooms];
			const active = await db.active({}, ctx);
			const row = active.find((g) => g.id === grant.id);
			if (!row || !authorized(active, grant, scope)) throw Error("Matrix permission required");
			const auth = await current(row.person, ctx);
			if (auth.account !== grant.account) throw Error("Matrix login changed");
			const read = await verified(services, auth, row.session, scope);
			if (!authorized(await db.active({}, ctx), grant, scope)) throw Error("Matrix permission changed");
			return read;
		},
	};
}

export function serveGrants(
	host: FacetHost<PiRoamPrincipal>,
	services = { ...matrixServices, access },
	github?: GitHubBinding,
): void {
	host.serve(
		records,
		(_params, self) => {
			const table = self.table(permissions);
			const sessions = self.get(store, {});
			return {
				active: async (_args, ctx) => {
					const rows = await self.tx(async (tx) => {
						const all: Entry[] = [];
						for await (const row of tx.rows(table, query(permissions))) all.push(row);
						return all;
					}, ctx);
					const accounts = new Set<string>();
					for (const person of new Set(rows.map((row) => row.person))) {
						const owner = await ctx.get(OwnerAccess, {
							callerKey: callerKey({ kind: "person", person, name: "" }),
						});
						const row = await sessions.load({ person }, ctx);
						if (owner.owner.value && row) accounts.add(accountOf(person, row.token));
					}
					return rows.filter((row) => accounts.has(row.account));
				},
				change: async ({ remove, ...row }, ctx) => {
					const binding = !remove && (await github?.(ctx));
					const dedicated =
						binding && binding.room !== "" && binding.room === row.room && binding.account === row.account;
					return self.tx(async (tx) => {
						const { account, session, room } = row;
						const key = { account, session, room };
						const old = await tx.get(table, key);
						if ((old?.id ?? "") !== row.id) return false;
						if (remove) tx.delete(table, key);
						else if (old?.allowWake !== row.allowWake)
							tx.put(table, { ...row, id: dedicated ? `github:${randomUUID()}` : randomUUID() });
						return true;
					}, ctx);
				},
			};
		},
		{ untraced: true },
	);
	host.serve(
		Grants,
		(_params, principal, _grant, self) => {
			if (principal.kind !== "person") throw Error("Owner required");
			const { person } = principal;
			const current = login(self, services);
			const db = self.get(records, {});
			const { target } = services.access(self);
			const unavailable = { account: "", grants: [], status: "登入已變更或無法確認，請重新整理聊天室。" };
			async function view(account: string, ctx: Context, status = "") {
				const active = await db.active({}, ctx);
				const mine = active
					.filter((g) => g.person === person && g.account === account)
					.map(({ person: _owner, ...g }) => g);
				return { account, grants: mine, status };
			}
			return {
				inspect: async ({ user }, ctx) => {
					const auth = await current(person, ctx);
					return auth.user === user ? view(auth.account, ctx) : unavailable;
				},
				allow: async (q, ctx) => {
					const auth = await current(person, ctx);
					if (auth.account !== q.account) return unavailable;
					try {
						await verified(services, auth, q.session, [q.room]);
					} catch {
						return view(q.account, ctx, "無法確認 Matrix 登入或聊天室成員身分，未授權。請重新整理聊天室。");
					}
					const binding = await github?.(ctx);
					const dedicated =
						!!binding && !!binding.room && binding.room === q.room && binding.account === auth.account;
					if (!(await target(q.session, ctx, dedicated)))
						return view(
							q.account,
							ctx,
							dedicated
								? "請確認此對話未封存，且只有擁有者能讀取。"
								: "請在工作階段的「共用」中開啟「私人」，確認未分享給其他人或 Agent，且未封存。",
						);
					if ((await current(person, ctx)).account !== q.account) return unavailable;
					const done = await db.change({ ...q, person, remove: false }, ctx);
					return view(
						q.account,
						ctx,
						done ? "已授權。請到該工作階段說明要訂閱的內容。" : "授權已變更，請重新確認。",
					);
				},
				revoke: async ({ account, id }, ctx) => {
					const row = (await db.active({}, ctx)).find(
						(g) => g.id === id && g.person === person && g.account === account,
					);
					const done = row && (await db.change({ ...row, remove: true }, ctx));
					return view(account, ctx, done ? "已撤銷授權。" : "授權已變更，請重新確認。");
				},
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}

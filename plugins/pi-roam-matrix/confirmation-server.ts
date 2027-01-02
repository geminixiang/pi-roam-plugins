import type { GitHubBinding } from "./github-server.ts";
import { ownerOnlyGrant } from "./scope.ts";
import { forbidden, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { access } from "./access.ts";
import { joinedRooms, post, syncRooms } from "./account-server.ts";
import { Confirm } from "./confirmation.ts";
import { records, login, verified, matrixServices } from "./grants-server.ts";
import { acceptInvitation, invitations } from "./invitations.ts";
import { Store, subscription } from "./subscription-server.ts";

const fail = (status: string) => ({ ok: false, status });
const stale = fail("聊天室或登入已變更，請重新整理後再確認。");
export function serveConfirmation(
	host: FacetHost<PiRoamPrincipal>,
	services = { ...matrixServices, access, syncRooms, post },
	github?: GitHubBinding,
) {
	host.serve(
		Confirm,
		(_params, principal, _grant, self) => {
			if (principal.kind !== "person") throw forbidden("Owner required");
			const person = principal.person;
			const current = login(self, services);
			const db = self.get(records, {});
			const queue = self.get(Store, {});
			const { target } = services.access(self);
			return {
				follow: async ({ session, conversation, filters, user, label, invited }, ctx) => {
					const { room, mode = "wake" } = filters;
					const auth = await current(person, ctx);
					if (auth.user !== user) return stale;
					const source = await github?.(ctx);
					const dedicated = !invited && !!room && source?.room === room && source.account === auth.account;
					const sameTarget = async () =>
						!!conversation && (await target(session, ctx, dedicated)) === conversation;
					if (!(await sameTarget()))
						return fail(
							dedicated ? "只有擁有者能讀取的主對話才能訂閱 GitHub。" : "請在未分享的私人主對話中訂閱。",
						);
					const synced = await services.syncRooms(auth);
					const joined = joinedRooms(synced).some((r) => r.id === room && r.name === label);
					if (!joined) {
						if (!invited || !invitations(synced, user).some((r) => r.id === room && !r.space)) return stale;
						const accepted = await acceptInvitation(synced, user, { room, user, name: label }, (path) =>
							services.post(auth.ca, path, {}, auth.token),
						);
						if (!accepted) return stale;
					}
					const reader = await verified(services, auth, session, [room]);
					const { next } = await reader.poll();
					const { account } = auth;
					if ((await current(person, ctx)).account !== account || !(await sameTarget())) return stale;
					const active = async () =>
						(await db.active({}, ctx)).find(
							(g) => g.account === account && g.session === session && g.room === room && g.person === person,
						);
					const existing = await active();
					if (existing && !existing.allowWake && mode === "wake")
						return fail("此對話僅允許稍後整理。請先在 Matrix 更改授權。");
					if (
						!existing &&
						!(await db.change(
							{ id: "", person, account, session, room, label, allowWake: mode === "wake", remove: false },
							ctx,
						))
					)
						return stale;
					const grant = existing ?? (await active());
					if (!grant) return stale;
					try {
						if (
							(dedicated && !ownerOnlyGrant(grant.id) && (await target(session, ctx)) !== conversation) ||
							!(await sameTarget()) ||
							(await active())?.id !== grant.id
						)
							throw Error("changed");
						await queue.add({ rule: subscription(session, conversation, grant, filters), cursor: next }, ctx);
						return { ok: true, status: "已訂閱" };
					} catch {
						if (!existing) await db.change({ ...grant, remove: true }, ctx);
						return fail("訂閱未確認，請重新檢查。");
					}
				},
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}

// What the plugin keeps: a row per session (its agent, its folder, the agent's own id of it) and a row per finished
// transcript item, each written once. Work under way is never here (`runs.ts`). It checks no caller.
import {
	eq,
	type FacetHost,
	json,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	arr,
	int,
} from "@earendil-works/pi-roam/v1";
import { AcpSessionId, AgentName, Item } from "./contract.ts";
import { acpPlugin } from "./plugin.ts";

const SessionRow = obj({ session: AcpSessionId, agent: AgentName, folder: str(), agentSession: str() });

export const AcpStore = acpPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		sessions: queries(SessionRow, { one: obj({ session: AcpSessionId }) }),
		/** A session's finished items, the newest first. */
		items: queries(Item, { ofSession: obj({ session: AcpSessionId }) }),
		make: method(obj({ session: AcpSessionId, agent: AgentName, folder: str() })),
		/** A session's row and its next item's number. */
		read: method(obj({ session: AcpSessionId }), obj({ row: opt(SessionRow), nextSeq: int() })),
		started: method(obj({ session: AcpSessionId, agentSession: str() })),
		add: method(obj({ session: AcpSessionId, items: arr(Item) })),
		clear: method(obj({ session: AcpSessionId })),
	},
});

const Sessions = acpPlugin.table("sessions", {
	version: 1,
	columns: { session: AcpSessionId, agent: str<AgentName>(), folder: str(), agentSession: str() },
	key: ["session"],
});

/** The key orders a session's items. */
const Items = acpPlugin.table("items", {
	version: 1,
	columns: { session: AcpSessionId, seq: int(), item: json(Item, { version: 1 }) },
	key: ["session", "seq"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AcpStore, (_params, self) => {
		const sessions = self.table(Sessions);
		const items = self.table(Items);
		const newestFirst = (session: AcpSessionId) =>
			query(Items)
				.where((row) => eq(row.session, session))
				.orderBy((row) => row.seq, "desc");
		return {
			sessions: self.queries(
				sessions,
				{ map: (row) => row, reads: ["session", "agent", "folder", "agentSession"] },
				// The key.
				{
					one: ({ session }: { session: AcpSessionId }) =>
						query(Sessions).where((row) => eq(row.session, session)),
				},
			),
			items: self.queries(
				items,
				{ map: ({ item }) => item, reads: ["item"] },
				// The key: the session fixed, its items the newest first.
				{ ofSession: ({ session }: { session: AcpSessionId }) => newestFirst(session) },
			),
			make: ({ session, agent, folder }, ctx) =>
				self.tx(async (tx) => {
					tx.put(sessions, { session, agent, folder, agentSession: "" });
					return null;
				}, ctx),
			read: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(sessions, { session });
					const newest = (await tx.page(items, newestFirst(session), 1)).items[0];
					return { ...(row === undefined ? {} : { row }), nextSeq: newest === undefined ? 0 : newest.seq + 1 };
				}, ctx),
			started: ({ session, agentSession }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(sessions, { session })) !== undefined)
						tx.update(sessions, { session }, { agentSession });
					return null;
				}, ctx),
			add: ({ session, items: added }, ctx) =>
				self.tx(async (tx) => {
					// Only for a session still there: a turn may end after its session was deleted.
					if ((await tx.get(sessions, { session })) === undefined) return null;
					for (const item of added) tx.put(items, { session, seq: item.seq, item });
					return null;
				}, ctx),
			clear: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(items, (row) => eq(row.session, session));
					tx.delete(sessions, { session });
					return null;
				}, ctx),
		};
	});
}

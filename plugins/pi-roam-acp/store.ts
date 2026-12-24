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
	EpochMs,
	evolveTable,
	oneOf,
} from "@earendil-works/pi-roam/v1";
import { AcpSessionId, AgentName, FileChange, Item, Usage } from "./contract.ts";
import { acpPlugin } from "./plugin.ts";

const SessionRow = obj({ session: AcpSessionId, agent: AgentName, folder: str(), agentSession: str() });

export const AcpStore = acpPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		sessions: queries(SessionRow, { one: obj({ session: AcpSessionId }) }),
		/** A session's finished items, the newest first. */
		items: queries(Item, { ofSession: obj({ session: AcpSessionId }) }),
		make: method(obj({ session: AcpSessionId, agent: AgentName, folder: str() })),
		/** A session's row and its next item's number. */
		read: method(obj({ session: AcpSessionId }), obj({ row: opt(SessionRow), nextSeq: int(), usage: opt(Usage) })),
		started: method(obj({ session: AcpSessionId, agentSession: str() })),
		/** A turn's end: its items, and what the session used by then. */
		add: method(obj({ session: AcpSessionId, items: arr(Item), usage: Usage })),
		clear: method(obj({ session: AcpSessionId })),
	},
});

const Sessions = acpPlugin.table("sessions", {
	version: 1,
	columns: { session: AcpSessionId, agent: str<AgentName>(), folder: str(), agentSession: str() },
	key: ["session"],
});

/** An item as version 1 kept it: without a message's sender and what a tool's call does. */
const ItemV1 = obj({
	seq: int({ min: 0 }),
	kind: oneOf("user", "agent", "thought", "tool", "error"),
	text: str(),
	title: str(),
	status: oneOf("running", "done", "failed"),
	changes: arr(FileChange),
	at: EpochMs,
});

/** The key orders a session's items. */
const ItemsV1 = acpPlugin.table("items", {
	version: 1,
	columns: { session: AcpSessionId, seq: int(), item: json(ItemV1, { version: 1 }) },
	key: ["session", "seq"],
});

/** Version 2: both optional, so an old item stands as it is. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Chord checks the result against `Item`.
const Items = evolveTable(ItemsV1, (t) => t.json("item", json(Item, { version: 2, migrate: (old) => old as Item })));

/** What each session used; no row before its first turn ends. */
const Used = acpPlugin.table("usage", {
	version: 1,
	columns: { session: AcpSessionId, usage: json(Usage, { version: 1 }) },
	key: ["session"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AcpStore, (_params, self) => {
		const sessions = self.table(Sessions);
		const items = self.table(Items);
		const used = self.table(Used);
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
					const usage = (await tx.get(used, { session }))?.usage;
					return {
						...(row === undefined ? {} : { row }),
						...(usage === undefined ? {} : { usage }),
						nextSeq: newest === undefined ? 0 : newest.seq + 1,
					};
				}, ctx),
			started: ({ session, agentSession }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(sessions, { session })) !== undefined)
						tx.update(sessions, { session }, { agentSession });
					return null;
				}, ctx),
			add: ({ session, items: added, usage }, ctx) =>
				self.tx(async (tx) => {
					// Only for a session still there: a turn may end after its session was deleted.
					if ((await tx.get(sessions, { session })) === undefined) return null;
					tx.put(used, { session, usage });
					for (const item of added) tx.put(items, { session, seq: item.seq, item });
					return null;
				}, ctx),
			clear: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(items, (row) => eq(row.session, session));
					tx.delete(used, { session });
					tx.delete(sessions, { session });
					return null;
				}, ctx),
		};
	});
}

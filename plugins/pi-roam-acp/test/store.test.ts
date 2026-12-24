// What version 0.1.0 kept still opens. The old definition is written out here: a changed one in `store.ts` must fail.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	EpochMs,
	epochNow,
	type Facet,
	type Host,
	int,
	json,
	method,
	num,
	obj,
	oneOf,
	opt,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { AcpSessionId, AcpSessionKind, NO_USAGE } from "../contract.ts";
import { acpPlugin } from "../plugin.ts";
import { AgentStore, serveAgentStore } from "../agent-store.ts";
import { ALLOW_ALL, CodingAgentId, CodingAgentKind } from "../agent-contract.ts";
import { AcpStore, serveStore } from "../store.ts";

const OldItem = obj({
	seq: int({ min: 0 }),
	kind: oneOf("user", "agent", "thought", "tool", "error"),
	text: str(),
	title: str(),
	status: oneOf("running", "done", "failed"),
	changes: arr(obj({ path: str(), before: str(), after: str() })),
	at: EpochMs,
});
const OldItems = acpPlugin.table("items", {
	version: 1,
	columns: { session: AcpSessionId, seq: int(), item: json(OldItem, { version: 1 }) },
	key: ["session", "seq"],
});
const OldStore = acpPlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({ session: AcpSessionId, item: OldItem })) },
});
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const items = self.table(OldItems);
		return {
			put: ({ session, item }, ctx) =>
				self.tx(async (tx) => {
					tx.put(items, { session, seq: item.seq, item });
					return null;
				}, ctx),
		};
	});
});

it("opens the items version 0.1.0 kept", async () => {
	const folder = await mkdtemp(path.join(tmpdir(), "acp-store-"));
	const file = path.join(folder, "store.db");
	const session = ids.thing("s", AcpSessionKind);
	const old = { kind: "user", text: "hi", title: "", status: "done", at: epochNow() } as const;
	try {
		await on(file, oldFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put({ session, item: { seq: 0, ...old, changes: [] } }, context);
		});
		await on(
			file,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(AcpStore, {}, context);
				const sender = { by: { kind: "server" }, name: "Pi" } as const;
				await store.make({ session, agent: "codex", folder: "/" }, context);
				await store.add(
					{ session, items: [{ ...old, seq: 1, changes: [], from: sender }], usage: { ...NO_USAGE, used: 5 } },
					context,
				);
				const { items } = await store.items.ofSession.page({ session }, 10, context);
				assert.deepEqual(
					items
						.map(({ seq, text, from }) => [seq, text, from?.name])
						.toSorted(([a], [b]) => Number(a) - Number(b)),
					[
						[0, "hi", undefined],
						[1, "hi", "Pi"],
					],
				);
				const { usage, nextSeq } = await store.read({ session }, context);
				assert.deepEqual([usage?.used, nextSeq], [5, 2]);
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

const OldChoice = obj({ value: str(), name: str() });
const OldSetup = obj({
	agent: oneOf("claude", "codex", "antigravity"),
	models: arr(obj({ value: str(), name: str(), size: opt(num()) })),
	efforts: arr(OldChoice),
	modes: arr(OldChoice),
	mode: str(),
	askedAt: EpochMs,
});
const OldAgents = acpPlugin.table("agents", {
	version: 1,
	columns: { thing: CodingAgentId, setup: json(OldSetup, { version: 1 }) },
	key: ["thing"],
});
const OldAgentStore = acpPlugin.local("agent-store", {
	version: 1,
	params: {},
	members: { put: method(obj({ thing: CodingAgentId, setup: OldSetup })) },
});

/** Nothing offered: a new list each. */
const lists = () => ({ models: [], efforts: [], modes: [] });

it("allows everything for an agent nobody chose a mode for, and keeps a chosen one", async () => {
	const folder = await mkdtemp(path.join(tmpdir(), "acp-agents-"));
	const file = path.join(folder, "store.db");
	const untouched = ids.thing("a", CodingAgentKind);
	const chosen = ids.thing("b", CodingAgentKind);
	const setup = { agent: "codex", models: [], efforts: [], modes: [], askedAt: epochNow() } as const;
	try {
		await on(
			file,
			defineFacet((host) => {
				host.serve(OldAgentStore, (_params, self) => {
					const agents = self.table(OldAgents);
					return {
						put: (row, ctx) =>
							self.tx(async (tx) => {
								tx.put(agents, row);
								return null;
							}, ctx),
					};
				});
			}),
			async (host) => {
				const store = await host.get(OldAgentStore, {}, context);
				await store.put({ thing: untouched, setup: { ...setup, ...lists(), mode: "agent" } }, context);
				await store.put({ thing: chosen, setup: { ...setup, ...lists(), mode: "read-only" } }, context);
			},
		);
		await on(
			file,
			defineFacet((host) => serveAgentStore(host)),
			async (host) => {
				const store = await host.get(AgentStore, {}, context);
				assert.equal((await store.read({ thing: untouched }, context)).setup?.mode, ALLOW_ALL);
				assert.equal((await store.read({ thing: chosen }, context)).setup?.mode, "read-only");
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

/** A host on the store file with `facet` loaded, for `work`; closed after it. */
async function on(file: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(file)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "acp", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

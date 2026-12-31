import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	sessionOf,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, makeWorkspace, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	person as guest,
	owner,
	TEST_MODEL_PROVIDER,
	ids,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { access, caller } from "../access.ts";

it("restricts Matrix access to the authenticated worker and owner-only main conversation", async (t) => {
	const profile = await mkdtemp(join(tmpdir(), "matrix-access-"));
	const before = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = profile;
	t.after(async () => {
		if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = before;
		await rm(profile, { recursive: true, force: true });
	});
	let gate!: ReturnType<typeof access>;
	const facet = defineFacet((host) => {
		contribute(host, "pi.test-access.gate", (self) => {
			gate = access(self);
		});
	});
	const server = await testServer(
		{ plugins: [TEST_MODEL_PROVIDER], facets: [{ name: "pi.test-access", facet }] },
		context,
	);
	try {
		const person = await owner(server, context);
		assert.throws(() => caller(person));
		assert.throws(() => caller({ kind: "server" }));
		const parent = await server.host.root(async (root) => (await root.get(Things, {})).pi({}, root), context);
		const provider = await testModelProvider(server, { workspace: parent, by: person, script: ["Done."] }, context);
		const makeSession = (shared: boolean) =>
			server.host.root(async (root) => {
				const things = await root.get(Things, {});
				const { workspace } = await makeWorkspace(
					things,
					SessionWorkspace,
					{
						workspace: parent,
						name: shared ? "Shared reader" : "Private reader",
						input: { shared, model: { provider, model: ids.model("faux-1"), thinking: "off" } },
						by: { kind: "person", person: person.person },
					},
					root,
				);
				return sessionOf(workspace);
			}, context);
		const session = await makeSession(false);
		assert.equal(caller({ kind: "worker", session }), session);
		const current = (trusted?: boolean) => gate.target(session, within("owner-only main", context), trusted);
		const main = await current();
		assert.ok(main);
		await assert.rejects(gate.wake(session, "not-main", "test", context));
		await gate.wake(session, main, "test-wake", within("first send", context));
		await gate.wake(session, main, "test-wake", within("retry", context));
		await server.host.root(
			async (root) => {
				const control = await root.get(SessionControl, { session });
				const answers = async () => control.answer({ entries: 20 }, root);
				let result = await answers();
				while (result.state === "working") {
					await wait(20, undefined, { signal: t.signal });
					result = await answers();
				}
				assert.deepEqual(
					result.answers.map(({ text, author }) => [text, author?.kind]),
					[["Done.", "plugin"]],
				);
			},
			within("notification", context),
		);
		while ((await server.workers(context))[session]) await wait(20, undefined, { signal: t.signal });
		const client = await server.client(person, context);
		const reader = await guest(server, { name: "Reader", in: [session], role: "viewer" }, context);
		assert.equal(await current(), "");
		await assert.rejects(gate.wake(session, main, "not-private", context));
		assert.equal(await current(true), "");
		await assert.rejects(gate.wake(session, main, "not-alone", context, true));
		await client.root(async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: session }), "share")!;
			const parentShare = withTicks(await ctx.get(Workspace, { workspace: parent }), "share")!;
			await share.unsetRole({ party: { kind: "person", person: reader.person } }, ctx);
			assert.equal(await current(), main);
			await share.setPrivate({ private: false }, ctx);
			assert.equal(await current(), "");
			await t.test("requires explicit trust on owner-only Shared sessions", async () => {
				assert.equal(await current(false), "");
				assert.equal(await current(true), main);
				await assert.rejects(gate.wake(session, main, "default", context));
				await gate.wake(session, main, "test-wake", context, true);
				while ((await server.workers(context))[session]) await wait(20, undefined, { signal: t.signal });
			});
			const viewer = { kind: "person", person: reader.person } as const;
			await t.test("rejects a viewer inherited from the parent", async () => {
				await parentShare.setRole({ party: viewer, role: "viewer" }, ctx);
				assert.equal(await current(true), "");
				await assert.rejects(gate.wake(session, main, "inherited", context, true));
				await parentShare.unsetRole({ party: viewer }, ctx);
				assert.equal(await current(true), main);
			});
			await t.test("rejects a group even before members are added", async () => {
				const group = await parentShare.makeGroup({ name: "Readers" }, ctx);
				const party = { kind: "group", group } as const;
				await parentShare.setRole({ party, role: "viewer" }, ctx);
				assert.equal(await current(true), "");
				await parentShare.unsetRole({ party }, ctx);
				assert.equal(await current(true), main);
			});
			await t.test("rejects another session's agents, not the session's own agent", async () => {
				const other = await makeSession(true);
				assert.ok(await gate.target(other, context, true));
				const party = { kind: "agent", session: other } as const;
				await share.setRole({ party, role: "viewer" }, ctx);
				assert.equal(await current(true), "");
				await share.unsetRole({ party }, ctx);
				assert.equal(await current(true), main);
			});
			const grant = await ctx.get(SessionAccess, { session, callerKey: callerKey(person) });
			const thing = grant.answer.value!.agentThing;
			await t.test("rejects direct transcript access without a session role", async () => {
				await share.setRole({ party: viewer, thing, role: "viewer" }, ctx);
				assert.equal(await current(true), "");
				await share.unsetRole({ party: viewer, thing }, ctx);
				assert.equal(await current(true), main);
			});
			await t.test("never targets a registered subagent", async () => {
				const conversation = "3" as ConversationKey;
				await server.host.root(async (root) => {
					const agent = await root.get(AgentKind.contract, { workspace: session, thing });
					await withTicks(agent, "spawn")!.addAgent({ conversation, name: "Helper" }, root);
				}, context);
				assert.equal(await current(true), main);
				await assert.rejects(gate.wake(session, conversation, "subagent", context, true));
			});
			await t.test("never redirects pending wakeups to another conversation", async () => {
				const agent = withTicks(await ctx.get(AgentKind.contract, { workspace: session, thing }), "configure")!;
				const other = "2" as ConversationKey;
				await assert.rejects(gate.wake(session, other, "not-main", context, true));
				await agent.setMain({ conversation: other }, ctx);
				assert.equal(await current(true), other);
				await assert.rejects(gate.wake(session, main, "old-main", context, true));
				await agent.setMain({ conversation: main as ConversationKey }, ctx);
			});
			await share.setPrivate({ private: true }, ctx);
			assert.equal(await current(), main);
			const move = withTicks(await ctx.get(Workspace, { workspace: parent }), "move")!;
			await move.archiveWorkspace({ workspace: session, archived: true }, ctx);
			assert.equal(await current(), "");
			assert.equal(await current(true), "");
			await move.archiveWorkspace({ workspace: session, archived: false }, ctx);
			assert.equal(await current(), main);
			await move.removeWorkspace({ workspace: session }, ctx);
			assert.equal(await current(true), "");
			assert.equal(await current(), "");
		}, context);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});

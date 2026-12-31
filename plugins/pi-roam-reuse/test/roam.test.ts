import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Ctx,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
const call = (code: string) => callAnswer("codemode", { code });
let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;

it("finds pre-existing work and restores the original native helper without spawning another", async () => {
	const folder = await mkdtemp(join(tmpdir(), "reuse-"));
	const before = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = join(folder, "profile");
	try {
		t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const by = { kind: "person", person: owner.person } as const;
		const helper = await testModelProvider(
			t,
			{ workspace: pi, by: owner, name: "Helper", script: ["Checked the basalt sample.", "Followup acknowledged."] },
			context,
		);
		const provider = await testModelProvider(
			t,
			{
				workspace: pi,
				by: owner,
				name: "Driver",
				script: [
					call(
						`await tools.pi__subagents__tools__spawn({name:'Atlas',task:'Verify quartz',model:{provider:'${helper}',model:'faux-1',thinking:'off'},once:true});return 'ready'`,
					),
					"Started.",
					call(
						`const found=await tools.geminixiang__reuse__tools__find({query:'quartz basalt'});const a=found.matches[0];if(!a.archived||a.name!=='Atlas'||!a.taskHits.includes('quartz')||!a.reportHits.includes('basalt'))throw Error('No evidence');const reply=await tools.pi__subagents__tools__send({to:a.name,message:'Recheck',wait:true});const {agents}=await tools.pi__subagents__tools__list({archived:true});return agents.length===1&&!agents[0].archived&&agents[0].conversation===a.conversation?reply.text:'wrong helper'`,
					),
					"Verified.",
				],
			},
			context,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const session = await asServer(async (ctx) =>
			sessionOf(
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{ workspace: pi, name: "Test", input: { model }, by },
						ctx,
					)
				).workspace,
			),
		);
		assert.match(await answerTo(session, "Start", "Started."), /Script completed/);
		await cp(fileURLToPath(new URL("../", import.meta.url)), join(t.userRoot, "reuse"), {
			recursive: true,
			filter: (file) => !file.endsWith("node_modules"),
		});
		await t.apply(context);
		assert.match(await answerTo(session, "Reuse", "Verified."), /Followup acknowledged/);
		assert.deepEqual(t.errors, []);
	} finally {
		await t?.close(context);
		if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = before;
		await rm(folder, { recursive: true, force: true });
	}
});
async function answerTo(session: SessionId, words: string, expected: string): Promise<string> {
	return (await t.client(owner, context)).root(async (ctx) => {
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: [words], whenBusy: "steer", requestId: uuidv7() }, ctx);
		const read = withTicks(feed, "read")!;
		const view = await until(
			read.view,
			(value) =>
				(value as ConversationView | null)?.entries.some(
					({ kind, model }) => kind === "pi.assistant" && JSON.stringify(model).includes(expected),
				) ?? false,
			within("the answer", ctx),
		);
		return JSON.stringify(
			(view as ConversationView).entries.filter(({ kind }) => kind === "pi.tool-result").map(({ model }) => model),
		);
	}, context);
}

async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	const thing = row === undefined ? undefined : idOf(AgentKind, row);
	assert.ok(thing);
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
	const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

function asServer<T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(work, context);
}

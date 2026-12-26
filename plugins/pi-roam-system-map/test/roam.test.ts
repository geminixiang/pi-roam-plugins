import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;

it("creates a map in an existing session and updates it through the agent tools", async () => {
	const dir = await mkdtemp(join(tmpdir(), "map-test-"));
	const previous = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = dir;
	try {
		t = await testServer({ plugins: [new URL("../", import.meta.url).pathname, TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const session = await createSession();
		await answerTo(session, "Hello", "Ready.");
		const output = await answerTo(session, "Draw the map", "Map ready.");
		assert.match(output, /revision-three-verified/);
	} finally {
		await t?.close(context);
		if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previous;
		await rm(dir, { recursive: true, force: true });
	}
});
async function createSession() {
	const by = { kind: "person", person: owner.person } as const;
	const code = `
const spec={title:'Test',sample:true,nodes:[{id:'one',name:'API'},{id:'two',name:'Worker'}],edges:[{from:'one',to:'two'}]};
const map=await tools.geminixiang__systemmap__map__make({spec});
const current=await tools.geminixiang__systemmap__map__read(map);
const changed=await tools.geminixiang__systemmap__map__change({...map,revision:current.revision,focus:'two',updates:[{node:'two',value:23,note:'Queue depth',status:'warning'}]});
const read=await tools.geminixiang__systemmap__map__read(map);
if(read.spec.nodes[1].values[0]!==23||read.spec.focus!=='two')throw Error('missing measurement');
const final=await tools.geminixiang__systemmap__map__write({...map,revision:changed.revision,spec});
return final.revision===3?['revision','three','verified'].join('-'):'wrong revision';`;
	const provider = await testModelProvider(
		t,
		{
			workspace: pi,
			by: owner,
			script: ["Ready.", callAnswer("codemode", { code }), "Map ready."],
		},
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		return sessionOf(
			(await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Use it", input: { model }, by }, ctx))
				.workspace,
		);
	});
}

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

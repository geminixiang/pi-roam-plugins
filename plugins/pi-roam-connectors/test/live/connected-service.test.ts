import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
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
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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
import { SERVICES } from "../../catalog/services.ts";

const ASK_WHO_AM_I = "return JSON.stringify(await tools.mcp__Hugging_Face__hf_whoami({}));";

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;

beforeEach(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
});
afterEach(() => t?.close(context));

it("gives a connected service's tools to the model of a new session", async () => {
	const service = SERVICES.find(({ id }) => id === "huggingface");
	assert.ok(service);
	const by = { kind: "person", person: owner.person } as const;
	await asServer(async (ctx) =>
		makeThing(
			await ctx.get(Things, {}),
			McpServerKind,
			{ workspace: pi, name: service.name, input: { transport: { kind: "http", url: service.url } }, by },
			ctx,
		),
	);
	const provider = await testModelProvider(
		t,
		{ workspace: pi, by: owner, script: [callAnswer("codemode", { code: ASK_WHO_AM_I }), "Done."] },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const session = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		return sessionOf(
			(await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Use it", input: { model }, by }, ctx))
				.workspace,
		);
	});
	const said = await answerTo(session, "Who am I on Hugging Face?");
	assert.match(said, /Script completed/);
	assert.match(said, /isError\\*":false/);
});

async function answerTo(session: SessionId, words: string): Promise<string> {
	return (await t.client(owner, context)).root(async (ctx) => {
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: [words], whenBusy: "steer", requestId: uuidv7() }, ctx);
		const read = withTicks(feed, "read")!;
		const view = await until(read.view, isDone, within("the answer", ctx));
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

const isDone = (view: unknown): boolean =>
	(view as ConversationView | null)?.entries.some(
		({ kind, model }) => kind === "pi.assistant" && JSON.stringify(model).includes("Done."),
	) ?? false;

function asServer<T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(work, context);
}

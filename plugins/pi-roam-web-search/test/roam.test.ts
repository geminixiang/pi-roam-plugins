import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { cp, mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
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
let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;

it("adds CLIProxyAPI search to a running session and honors changes to the search model", async () => {
	const root = fileURLToPath(new URL("../", import.meta.url));
	const folder = await mkdtemp(join(tmpdir(), "roam-websearch-"));
	const profile = join(folder, "profile");
	const before = process.env.PI_CODING_AGENT_DIR;
	const server = createServer((req, res) => {
		if (req.method !== "POST" || req.url !== "/v1/responses" || req.headers.authorization !== "Bearer fake") {
			res.writeHead(400).end();
			return;
		}
		req.resume();
		res.writeHead(200, { "content-type": "text/event-stream" });
		for (const event of [
			{ type: "response.web_search_call.completed" },
			{ type: "response.output_text.delta", delta: "Found the official release page." },
			{
				type: "response.output_text.annotation.added",
				annotation: { url: "https://www.python.org/", title: "Python" },
			},
			{ type: "response.completed" },
		])
			res.write(`data: ${JSON.stringify(event)}\n\n`);
		res.end();
	});
	try {
		server.listen(0, "127.0.0.1");
		await once(server, "listening");
		const address = server.address();
		assert.ok(address && typeof address !== "string");
		await mkdir(profile);
		await writeFile(
			join(profile, "cliproxyapi.json"),
			JSON.stringify({ baseUrl: `http://127.0.0.1:${address.port}`, apiKey: "fake" }),
		);
		await writeFile(join(profile, "cliproxyapi-websearch.json"), JSON.stringify({ searchModel: "search-only" }));
		process.env.PI_CODING_AGENT_DIR = profile;
		t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const session = await createSession();
		await answerTo(session, "Say hello.", "Ready.");
		const plugin = join(t.userRoot, "websearch");
		await mkdir(plugin, { recursive: true });
		await Promise.all(
			(await readdir(root))
				.filter((name) => /\.(ts|json|md)$/.test(name))
				.map((name) => cp(join(root, name), join(plugin, name))),
		);
		await t.apply(context);
		const first = await answerTo(session, "Find the Python release.", "First search done.");
		assert.match(first, /Script completed/);
		assert.match(first, /Found the official release page/);
		assert.match(first, /www\.python\.org/);
		assert.match(first, /search-only/);
		await writeFile(join(profile, "cliproxyapi-websearch.json"), JSON.stringify({ searchModel: "another-model" }));
		const second = await answerTo(session, "Search again.", "Second search done.");
		assert.match(second, /another-model/);
	} finally {
		await t?.close(context);
		server.close();
		if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = before;
		await rm(folder, { recursive: true, force: true });
	}
});

async function createSession() {
	const by = { kind: "person", person: owner.person } as const;
	const code = 'return await tools.geminixiang__websearch__tools__search({ query: "Python releases" });';
	const provider = await testModelProvider(
		t,
		{
			workspace: pi,
			by: owner,
			script: [
				"Ready.",
				callAnswer("codemode", { code }),
				"First search done.",
				callAnswer("codemode", { code }),
				"Second search done.",
			],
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

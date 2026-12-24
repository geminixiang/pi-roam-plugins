import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Ctx,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { Reader } from "../../brief/reader-contract.ts";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(path.join(tmpdir(), "inbox-without-mgrd-"));

let t: TestServer;
let owner: PagePerson;
beforeEach(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER, new URL("../..", import.meta.url).pathname] }, context);
	owner = await machineOwner(t, context);
});
afterEach(() => t?.close(context));

const asServer = <T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> => t.host.root(work, context);

async function asking(script: readonly string[]) {
	const workspace = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(t, { workspace, by: owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const by = { kind: "person", person: owner.person } as const;
	const session: SessionId = await asServer(async (ctx) =>
		sessionOf(
			(
				await makeWorkspace(
					await ctx.get(Things, {}),
					SessionWorkspace,
					{ workspace, name: "Reader", input: { model }, by },
					ctx,
				)
			).workspace,
		),
	);
	const question = {
		provider,
		model: "faux-1",
		instructions: "Answer with JSON.",
		input: "字".repeat(60_000),
		requestId: "one",
	};
	return { session, question };
}

it("answers from a conversation of its own", async () => {
	const { session, question } = await asking(['{"turn":"me"}']);
	const { answer } = await asServer(async (ctx) => (await ctx.get(Reader, { session })).ask(question, ctx));
	assert.equal(answer, '{"turn":"me"}');
});

it("runs no tool, whatever the text talks the model into", async () => {
	const { session, question } = await asking([callAnswer("bash", { command: "touch /tmp/inbox-reader-ran" }), "{}"]);
	const { answer } = await asServer(async (ctx) => (await ctx.get(Reader, { session })).ask(question, ctx));
	assert.equal(answer, "{}");
	assert.ok(!existsSync("/tmp/inbox-reader-ran"));
});

it("answers nobody but the server", async () => {
	const { session, question } = await asking(["{}"]);
	const link = await t.client(owner, context);
	await assert.rejects(link.root(async (ctx) => (await ctx.get(Reader, { session })).ask(question, ctx), context));
});

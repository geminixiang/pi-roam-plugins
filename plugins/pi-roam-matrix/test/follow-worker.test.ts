import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, RequestInbox, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Follow } from "../follow.ts";

test("only a private main can request a follow, and the card carries only its requested filters and conversation", async (t) => {
	const profile = await mkdtemp(join(tmpdir(), "matrix-follow-"));
	const before = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = profile;
	t.after(async () => {
		if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = before;
		await rm(profile, { recursive: true, force: true });
	});
	const root = fileURLToPath(new URL("../", import.meta.url));
	const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, ctx);
	try {
		const h = await testHarness(server, { plugins: [root] }, ctx);
		try {
			const client = await server.client(await owner(server, ctx), ctx);
			const inbox = () =>
				client.root(async (c) => (await c.get(RequestInbox, {})).actionablePage({ limit: 10 }, c), ctx);
			const filters = { room: "#devops", keyword: "deploy", mentioned: true, mode: "pending" };
			const code = `return await tools.geminixiang__matrix__subscriptions__subscribe(${JSON.stringify(filters)})`;
			async function ask() {
				h.respond([
					fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
					fauxAssistantMessage([fauxText("Done.")]),
				]);
				assert.equal((await h.ask("Follow #devops", ctx)).status, "done");
				return h.results().at(-1)!;
			}
			assert.match((await ask()).text, /private session/i);
			assert.equal((await inbox()).rows.length, 0);
			await client.root(async (c) => {
				const share = withTicks(await c.get(Workspace, { workspace: h.workspace }), "share")!;
				await share.setPrivate({ private: true }, c);
			}, ctx);
			const result = await ask();
			assert.equal(result.isError, false, result.text);
			const { rows } = await inbox();
			assert.equal(rows.length, 1, result.text);
			const [row] = rows;
			assert.equal(row.workspace, h.workspace);
			assert.equal(row.type, Follow.name);
			assert.equal(row.atLeast, "admin");
			assert.deepEqual(row.input, { filters, conversation: "1" });
			assert.ok(result.text.includes(row.request));
			assert.match(result.text, /open/);
			assert.deepEqual(h.errors, []);
		} finally {
			await h.close(ctx);
		}
	} finally {
		await server.close(ctx);
	}
});

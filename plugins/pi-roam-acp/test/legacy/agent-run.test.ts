import assert from "node:assert/strict";
import { chmod, cp, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, epochNow, until } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { AcpSessionKind, NO_USAGE } from "../../contract.ts";
import { AcpStore } from "../../legacy/store.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RELEASE = process.env.ACP_HISTORY_RELEASE;
const seed = `import {defineFacet} from "@earendil-works/pi-roam/v1";
import {thingServer} from "@earendil-works/pi-roam/v1/server";
import {AcpSessionKind} from "./contract.ts";
import {AcpStore,serveStore} from "./legacy/store.ts";
export default defineFacet(host=>{
 serveStore(host);
 thingServer(host,AcpSessionKind,{
 making:async({thing,input},ctx)=>{await (await ctx.get(AcpStore,{})).make({session:thing,...input},ctx);},
 implement:()=>{throw new Error("Fixture only writes history.");},
 });
});`;

it("opens, archives and deletes standalone history without reviving its executor", async (t) => {
	const dir = await realpath(await mkdtemp(path.join(tmpdir(), "acp-history-")));
	const plugin = path.join(dir, "plugin");
	const previous = process.env.PATH;
	let server: TestServer;
	t.after(async () => {
		await server?.close(context);
		process.env.PATH = previous;
		await rm(dir, { recursive: true, force: true });
	});
	const copy = async (source: string) => {
		await cp(source, plugin, { recursive: true, filter: (file) => path.basename(file) !== "node_modules" });
		for (const dep of ["@agentclientprotocol/sdk", "zod"])
			await cp(path.resolve(ROOT, "../../node_modules", dep), path.join(plugin, "node_modules", dep), {
				recursive: true,
			});
	};
	await copy(RELEASE ?? ROOT);
	if (!RELEASE) await writeFile(path.join(plugin, "server.ts"), seed);
	const fake = fileURLToPath(new URL("../fixtures/fake-agent.ts", import.meta.url));
	const command = path.join(dir, "agy");
	await writeFile(command, `#!/bin/sh\nexec "${process.execPath}" "${fake}"\n`);
	await chmod(command, 0o755);
	process.env.PATH = `${dir}:${previous}`;
	server = await testServer({ plugins: [plugin] }, context);
	const ann = await owner(server, context);
	const workspace = (await thingsStore(server.host, context)).pi;
	const by = { kind: "person", person: ann.person } as const;
	const { thing } = await server.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				AcpSessionKind,
				{ workspace, name: "Previous", input: { agent: "antigravity", folder: dir }, by },
				ctx,
			),
		context,
	);
	const params = { workspace, thing };
	if (RELEASE) {
		await server.host.root(
			async (ctx) => {
				const ref = await ctx.get(AcpSessionKind.contract, params);
				await ref.send!({ text: "hi" }, ctx);
				await until(ref.items!, (v) => v.rows.length === 2, within("old turn", ctx));
			},
			context,
			{ principal: ann },
		);
	} else {
		await server.host.root(async (ctx) => {
			const row = { title: "", changes: [], status: "done" as const, at: epochNow() };
			await (
				await ctx.get(AcpStore, {})
			).add(
				{
					session: thing,
					items: [
						{ ...row, seq: 0, kind: "user", text: "hi", from: { by, name: ann.name } },
						{ ...row, seq: 1, kind: "agent", text: "Hello from the agent" },
					],
					usage: NO_USAGE,
				},
				ctx,
			);
		}, context);
	}
	await server.stop(context);
	await rm(plugin, { recursive: true });
	await copy(ROOT);
	server = await server.restart(context);
	await server.host.root(
		async (ctx) => {
			const ref = await ctx.get(AcpSessionKind.contract, params);
			const { rows } = await until(ref.items!, (v) => v.rows.length === 2, within("history", ctx));
			assert.deepEqual(
				rows.map((row) => row.text),
				["Hello from the agent", "hi"],
			);
			assert.equal(rows[1]?.from?.name, ann.name);
			assert.equal(ref.folder!.value, dir);
			assert.equal(ref.agent!.value, "antigravity");
			assert.equal(ref.live!.value.state, "resting");
			await assert.rejects(ref.send!({ text: "new" }, ctx), /read-only/);
			await assert.rejects(ref.wake!(ctx), /read-only/);
			await assert.rejects(ref.stop!(ctx), /read-only/);
			await assert.rejects(ref.answer!({ ask: "ask", answer: "yes" }, ctx), /read-only/);
			await assert.rejects(ref.setOption!({ option: "mode", value: "default" }, ctx), /read-only/);
			await ref.archiveActivity!({ archived: true }, ctx);
			await until(ref.activity!, (activity) => activity.archived, within("archive", ctx));
			assert.equal((await until(ref.items!, () => true, ctx)).rows.length, 2);
		},
		context,
		{ principal: ann },
	);
	await (await thingsStore(server.host, context)).remove(params, context);
	await server.host.root(async (ctx) => {
		const store = await ctx.get(AcpStore, {});
		for (let i = 0; i < 100; i++) {
			const result = await store.read({ session: thing }, ctx);
			if (!result.row) {
				assert.deepEqual(result, { nextSeq: 0 });
				return;
			}
			await new Promise((resolve) => setTimeout(resolve, 25));
		}
		assert.fail("The deleted session still has stored history.");
	}, context);
});

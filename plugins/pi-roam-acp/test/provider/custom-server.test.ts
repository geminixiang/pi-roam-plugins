import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { makeWorkspace, makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner,
	type PagePerson,
	person,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { ALLOW_ALL, LAUNCH } from "../../provider/contract.ts";
import { CustomAgentKind, type Program } from "../../provider/custom.ts";
import { validateProgram } from "../../provider/custom-server.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const fake = fileURLToPath(new URL("../fixtures/fake-agent.ts", import.meta.url));
const program: Program = { label: "Fixture", command: process.execPath, args: [fake, "default"] };

it("rejects relative executable paths, shell command lines and credentials without echoing them", () => {
	validateProgram({ label: "Example", command: "example-agent", args: ["--acp", "a b"] });
	for (const command of ["./local", "bin/tool", "tool --acp", "agent\nrun", "-x"])
		assert.throws(() => validateProgram({ ...program, command }));
	for (const arg of [
		"--api-key=privatevalue",
		"--token",
		"API_TOKEN=privatevalue",
		"https://test:privatevalue@localhost",
		"--header=Authorization: Bearer privatevalue",
		"sk-privatevalue",
	]) {
		assert.throws(
			() => validateProgram({ ...program, args: [arg] }),
			(error: unknown) =>
				error instanceof Error && error.message.includes("credentials") && !error.message.includes("privatevalue"),
		);
	}
});

it("discovers an owner-configured ACP program with YOLO on, retains native models and refreshes without resetting mode", async (t) => {
	const folder = await mkdtemp(path.join(tmpdir(), "acp-custom-test-"));
	const plugin = path.join(folder, "plugin");
	const previous = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = folder;
	t.after(async () => {
		if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previous;
		await rm(folder, { recursive: true, force: true });
	});
	await cp(root, plugin, { recursive: true, filter: (file) => path.basename(file) !== "node_modules" });
	for (const dep of ["@agentclientprotocol/sdk", "zod"])
		await cp(path.resolve(root, "../../node_modules", dep), path.join(plugin, "node_modules", dep), {
			recursive: true,
		});
	const server = await testServer({ plugins: [plugin] }, context);
	try {
		const workspace = await server.host.root(async (ctx) => {
			await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(thing) => thing !== "",
				within("This device", ctx),
			);
			return (await ctx.get(Things, {})).pi({}, ctx);
		}, context);
		const ann = await owner(server, context);
		const ben = await person(server, { name: "Ben", in: [workspace] }, context);
		const add = (who: PagePerson, input: Program) =>
			server.host.root(
				async (ctx) =>
					makeThing(
						await ctx.get(Things, {}),
						CustomAgentKind,
						{ workspace, name: input.label, input, by: { kind: "person", person: who.person } },
						ctx,
					),
				context,
			);
		await assert.rejects(add(ben, program), /Pi owner/);
		await assert.rejects(add(ann, { ...program, args: ["--token"] }), /credentials/);
		const { thing } = await add(ann, program);
		const params = { thing, workspace };
		const session = await server.host.root(
			async (ctx) =>
				sessionOf(
					(
						await makeWorkspace(
							await ctx.get(Things, {}),
							SessionWorkspace,
							{
								workspace,
								name: "Test",
								input: { model: { provider: thing, model: ids.model("a"), thinking: "off" } },
								by: { kind: "person", person: ann.person },
							},
							ctx,
						)
					).workspace,
				),
			context,
		);
		const localMachine = await server.host.root(
			async (ctx) => {
				const ref = await ctx.get(CustomAgentKind.contract, { thing, workspace: session });
				const { env } = await ref.authorize!({ model: ids.model("not a command"), revision: "wrong" }, ctx);
				const launch = env?.[LAUNCH];
				assert.ok(launch);
				const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
				assert.deepEqual(JSON.parse(launch), { agent: "custom", thing, device, program, mode: ALLOW_ALL });
				await ref.learned!({ model: "a", size: 1234 }, ctx);
				assert.ok(device);
				return device;
			},
			context,
			{ principal: { kind: "worker", session } },
		);
		await (
			await thingsStore(server.host, context)
		).setSwitch({ workspace: session, item: { kind: "thing", thing: localMachine }, shown: false }, context);
		await server.host.root(
			async (ctx) => {
				const ref = await ctx.get(CustomAgentKind.contract, { thing, workspace: session });
				await assert.rejects(ref.authorize!({}, ctx), /not available/);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
		await server.host.root(
			async (ctx) => {
				const ref = await ctx.get(CustomAgentKind.contract, params);
				assert.equal(ref.label.value, "Fixture");
				assert.equal(ref.mode.value, ALLOW_ALL);
				assert.deepEqual(
					ref.modes.value.map((m) => m.value),
					[ALLOW_ALL, "", "default", "plan"],
				);
				const { rows } = await until(ref.models, (v) => v.rows.length === 2, within("models", ctx));
				assert.deepEqual(
					rows.map((model) => model.model),
					["a", "b"],
				);
				assert.equal(ref.info.value.providerType, `acp-custom-${thing}`);
				await assert.rejects(ref.setMode!({ mode: "yolo" }, ctx));
				await ref.setMode!({ mode: "plan" }, ctx);
				await ref.refreshModels!({}, ctx);
				assert.equal(ref.mode.value, "plan");
				assert.equal(
					(await until(ref.models, (v) => v.rows[0]?.contextWindow === 1234, within("learned size", ctx))).rows[0]
						?.model,
					"a",
				);
				await ref.setMode!({ mode: "" }, ctx);
			},
			context,
			{ principal: ann },
		);
		await server.host.root(
			async (ctx) => {
				const ref = await ctx.get(CustomAgentKind.contract, params);
				assert.equal(ref.mode.value, "");
				await assert.rejects(async () => ref.setMode!({ mode: ALLOW_ALL }, ctx));
				await assert.rejects(async () => ref.refreshModels!({}, ctx));
			},
			context,
			{ principal: ben },
		);
		const fixture = fileURLToPath(new URL("../fixtures/drop-agent.ts", import.meta.url));
		const other = await add(ann, { ...program, args: [fixture, path.join(folder, "log")] });
		await server.host.root(
			async (ctx) => {
				const ref = await ctx.get(CustomAgentKind.contract, { workspace, thing: other.thing });
				const { rows } = await until(ref.models, (v) => v.rows.length > 0, within("efforts", ctx));
				assert.equal(rows[0]?.model, "default");
				assert.ok(rows[0]?.thinkingLevels.includes("high"));
				assert.notEqual(ref.info.value.providerType, `acp-custom-${thing}`);
			},
			context,
			{ principal: ann },
		);
	} finally {
		await server.close(context);
	}
});

import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { AgentChat, optionOf } from "../../acp/chat-client.ts";
import { ALLOW_ALL } from "../../provider/contract.ts";
import { sessionOptions, wordsOf } from "../../acp/protocol-parse.ts";
import { clientServices, type ClientServices } from "../../acp/client-services.ts";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

function peer(t: TestContext, client?: () => ClientServices) {
	const outgoing = new TransformStream<Uint8Array>();
	const incoming = new TransformStream<Uint8Array>();
	const reader = outgoing.readable.getReader();
	const writer = incoming.writable.getWriter();
	const chat = new AgentChat({
		folder: "/mock",
		custom: true,
		client,
		open: async () => ({
			input: outgoing.writable,
			output: incoming.readable,
			stderr: () => "",
			ended: reader.closed,
			close: () => {
				void reader.cancel();
			},
		}),
	});
	t.after(() => chat.close());
	async function receive() {
		const { value } = await reader.read();
		assert.ok(value);
		return JSON.parse(new TextDecoder().decode(value));
	}
	const send = (packet: object) =>
		writer.write(new TextEncoder().encode(`${JSON.stringify({ jsonrpc: "2.0", ...packet })}\n`));
	async function request(method: string) {
		const packet = await receive();
		assert.equal(packet.method, method);
		return { params: packet.params, reply: (result: object) => send({ id: packet.id, result }) };
	}
	async function start(response: object) {
		const started = chat.start();
		const init = await request("initialize");
		assert.equal(init.params.protocolVersion, 1);
		assert.equal(init.params.clientCapabilities.terminal, !!client);
		assert.equal(init.params.clientCapabilities.fs.writeTextFile, !!client);
		await init.reply({ protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true } } });
		const create = await request("session/new");
		assert.deepEqual(create.params, { cwd: "/mock", mcpServers: [] });
		await create.reply({ sessionId: "s", ...response });
		await started;
		assert.equal(chat.images, true);
	}
	return { chat, start, receive, request, send };
}

const modes = { currentModeId: "default", availableModes: ["default", "plan", "yolo"].map((id) => ({ id, name: id })) };
const models = {
	currentModelId: "one",
	availableModels: ["one", "two"].map((modelId) => ({ modelId, name: modelId })),
};
const choice = { model: "default", effort: undefined, mode: ALLOW_ALL };

it("rejects a different negotiated protocol before session/new", async (t) => {
	const { chat, request } = peer(t);
	const rejected = assert.rejects(chat.start(), /protocol version 2/);
	await (await request("initialize")).reply({ protocolVersion: 2 });
	await rejected;
});

it("sends classic setters only for advertised models and modes, respecting mode updates", async (t) => {
	const { chat, start, request, send } = peer(t);
	await start({ modes, models });
	await assert.rejects(chat.choose({ ...choice, model: "missing" }), /model/);
	const chosen = chat.choose({ ...choice, model: "two" });
	const model = await request("session/set_model");
	assert.deepEqual(model.params, { sessionId: "s", modelId: "two" });
	await model.reply({});
	const mode = await request("session/set_mode");
	assert.deepEqual(mode.params, { sessionId: "s", modeId: "yolo" });
	await mode.reply({});
	await chosen;
	assert.equal(optionOf(chat.options, "model")?.value, "two");
	assert.equal(optionOf(chat.options, "mode")?.value, "yolo");
	const ask = assert.rejects(chat.choose({ ...choice, model: "two", mode: "" }), /confirm mode/);
	const reset = await request("session/set_mode");
	assert.equal(reset.params.modeId, "default");
	await send({
		method: "session/update",
		params: { sessionId: "s", update: { sessionUpdate: "current_mode_update", currentModeId: "plan" } },
	});
	await reset.reply({});
	await ask;
	assert.equal(optionOf(chat.options, "mode")?.value, "plan");
	assert.throws(() => chat.prompt([]), /permission mode/);
});

it("uses the real config id and checks the returned value before a non-YOLO prompt", async (t) => {
	const { chat, start, request } = peer(t);
	const configOptions = [
		{
			id: "permissions",
			category: "mode",
			name: "Permissions",
			type: "select",
			currentValue: "default",
			options: ["plan", "default"].map((value) => ({ value, name: value })),
		},
	];
	await start({ modes, configOptions });
	const failed = assert.rejects(chat.choose({ ...choice, mode: "plan" }), /confirm mode/);
	const set = await request("session/set_config_option");
	assert.deepEqual(set.params, { sessionId: "s", configId: "permissions", value: "plan" });
	await set.reply({ configOptions });
	await failed;
	assert.throws(() => chat.prompt([]), /permission mode/);
	await assert.rejects(chat.choose({ ...choice, mode: "yolo" }), /approval/);
});

it("discovers categorized selectors before aliases, preserving their ids", () => {
	const options = sessionOptions({
		configOptions: ["permission_mode", "modelId", "thinking-level", "engine"].map((id) => ({
			id,
			name: id,
			type: "select",
			category: id === "engine" ? "model" : null,
			currentValue: "a",
			options: [{ name: "A", value: "a" }],
		})),
	});
	assert.equal(optionOf(options, "model")?.id, "engine");
	assert.equal(optionOf(options.slice(0, 3), "model")?.id, "modelId");
	assert.equal(optionOf(options, "mode")?.id, "permission_mode");
	assert.equal(optionOf(options, "effort")?.id, "thinking-level");
});

it("uses allow_once locally without assuming a native YOLO option", async (t) => {
	const { chat, start, request, send, receive } = peer(t);
	await start({});
	await chat.choose(choice);
	chat.prompt([{ type: "text", text: "go" }]);
	const prompt = await request("session/prompt");
	await send({
		id: 84,
		method: "session/request_permission",
		params: {
			sessionId: "s",
			toolCall: { toolCallId: "tool" },
			options: [
				{ kind: "allow_always", optionId: "always", name: "Always" },
				{ kind: "allow_once", optionId: "once", name: "Once" },
			],
		},
	});
	assert.deepEqual((await receive()).result.outcome, { outcome: "selected", optionId: "once" });
	await prompt.reply({ stopReason: "end_turn" });
	assert.equal((await chat.next())?.kind, "step");
	assert.equal((await chat.next())?.kind, "end");
});

it("limits advertised services to the active YOLO session and closes once", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "acp-wire-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	let closed = 0;
	let reads = 0;
	const { chat, request, start, send, receive } = peer(t, () => ({
		...clientServices(root),
		close: () => {
			closed++;
		},
		readTextFile: async () => {
			reads++;
			return { content: "mock" };
		},
	}));
	const read = async (sessionId: string) => {
		await send({ method: "fs/read_text_file", id: 42, params: { sessionId, path: join(root, "example") } });
		return receive();
	};
	await start({});
	assert.ok((await read("s")).error);
	await chat.choose(choice);
	chat.prompt([{ type: "text", text: "read" }]);
	const prompt = await request("session/prompt");
	assert.ok((await read("other")).error);
	assert.deepEqual((await read("s")).result, { content: "mock" });
	await prompt.reply({ stopReason: "end_turn" });
	assert.equal((await chat.next())?.kind, "end");
	await chat.choose({ ...choice, mode: "" });
	chat.prompt([{ type: "text", text: "ask" }]);
	const second = await request("session/prompt");
	assert.ok((await read("s")).error);
	await second.reply({ stopReason: "end_turn" });
	assert.equal((await chat.next())?.kind, "end");
	assert.equal(reads, 1);
	chat.close();
	assert.equal(closed, 1);
});

it("explains missing external authentication without copying agent credentials", () => {
	const error = Object.assign(new Error("private response"), { code: -32000 });
	const text = wordsOf(error, "sensitive");
	assert.match(text, /Sign in with its CLI/);
	assert.doesNotMatch(text, /sensitive|private response/);
});

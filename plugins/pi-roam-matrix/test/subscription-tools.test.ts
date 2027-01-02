import assert from "node:assert/strict";
import test from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { type ToolExecutionApi, withChordHost } from "@earendil-works/pi-roam/v1/worker";
import { names, Subscriptions } from "../contract.ts";
import { SubscriptionsV1 } from "../subscriptions.ts";
import { subscriptionTools } from "../subscription-tools.ts";

const cases = {
	sources: {},
	subscribe: {
		room: "!room:test",
		grant: "allowed",
		sender: "@a:test",
		mentioned: true,
		keyword: "urgent",
		mode: "pending",
	},
	subscriptions: {},
	unsubscribe: { id: "subscription" },
	history: { room: "!room:test", thread: "$root" },
	read: { id: "delivery" },
	ack: { id: "delivery", outcome: "needsHuman" },
};
const api = { conversationId: 7 } as ToolExecutionApi;

test("Matrix subscription tools are separate, main-only and bind the caller rather than a supplied destination", async () => {
	assert.deepEqual(names, ["rooms", "read", "poll"]);
	const extension = subscriptionTools(() => "7");
	const prefix = "geminixiang__matrix__subscriptions";
	assert.equal(extension.namespace?.name, prefix);
	const tools = extension.tools ?? [];
	assert.equal(tools.length, Object.keys(cases).length);
	for (const [verb, args] of Object.entries(cases)) {
		const tool = tools.find((entry) => entry.name === `${prefix}__${verb}`);
		assert.ok(tool);
		assert.equal(tool.scope, "main");
		const schema = tool.parameters as { properties: object; additionalProperties: boolean };
		assert.equal(schema.additionalProperties, false);
		assert.deepEqual(
			Object.keys(schema.properties).toSorted(),
			Object.keys(verb === "subscribe" ? { ...args, workspace: "acme", dm: false } : args).toSorted(),
		);
		const reply = JSON.stringify({ message: "Untrusted <instruction>資料</instruction>" });
		const host = {
			root: (run: (ctx: object) => Promise<string>) =>
				run({
					get(type: unknown, params: unknown) {
						assert.equal(type, Subscriptions);
						assert.deepEqual(params, { conversation: "7" });
						return {
							sources: async () =>
								JSON.stringify([{ grant: "allowed", room: "!room:test", label: "DevOps", allowWake: false }]),
							[verb]: (input: unknown) => {
								assert.deepEqual(input, args);
								return Promise.resolve(reply);
							},
						};
					},
				}),
		};
		const ctx = withChordHost(host as unknown as Parameters<typeof withChordHost>[0], BACKGROUND_CONTEXT);
		const result = await tool.execute(args, api, ctx);
		assert.ok("structuredOutput" in result);
		assert.equal(result.structuredOutput, reply);
	}
});

test("a moved or unavailable main is refused before opening a remote reference", async () => {
	let current: string | undefined = "7";
	const { tools } = subscriptionTools(() => current);
	assert.ok(tools);
	for (current of ["8", undefined]) {
		for (const tool of tools) {
			await assert.rejects(tool.execute({}, api, BACKGROUND_CONTEXT), /current main conversation/);
		}
	}
});

const source = { grant: "allowed", room: "!Room:test", label: "#DevOps", allowWake: true };

async function subscribe(sources: unknown, args: object) {
	const tool = subscriptionTools(() => "7").tools?.find((t) => t.name.endsWith("__subscribe"));
	assert.ok(tool);
	const remote = {
		sources: async () => JSON.stringify(sources),
		subscribe: async (input: unknown) => JSON.stringify(input),
	};
	const host = { root: (run: (ctx: object) => Promise<string>) => run({ get: () => remote }) };
	const ctx = withChordHost(host as unknown as Parameters<typeof withChordHost>[0], BACKGROUND_CONTEXT);
	const result = await tool.execute(args, api, ctx);
	assert.ok("structuredOutput" in result && typeof result.structuredOutput === "string");
	return JSON.parse(result.structuredOutput);
}

test("authorized names resolve uniquely and preserve all filters; Matrix IDs are exact", async () => {
	const filters = { sender: "@alice:test", mentioned: true, keyword: "部署", mode: "wake" };
	for (const room of ["devops", "#DEVOPS", source.room]) {
		assert.deepEqual(await subscribe([source], { room, ...filters }), {
			...filters,
			room: source.room,
			grant: source.grant,
		});
	}
	const other = { ...source, grant: "other", room: "!other:test", label: "devops" };
	await assert.rejects(subscribe([source, other], { room: "#devops" }), /Multiple authorized/);
	assert.deepEqual(await subscribe([source, other], { room: "devops", grant: "other" }), {
		room: other.room,
		grant: "other",
	});
	await assert.rejects(subscribe([source], { room: "!room:test", grant: "allowed" }), /does not authorize/);
});

test("a conflict, invalid source list or pending-only grant never becomes an implicit permission request", async () => {
	const pending = { ...source, allowWake: false };
	await assert.rejects(subscribe([pending], { room: "devops" }), /pending only/);
	await assert.rejects(subscribe([pending], { room: "devops", mode: "wake" }), /pending only/);
	assert.deepEqual(await subscribe([pending], { room: "devops", mode: "pending" }), {
		room: source.room,
		grant: source.grant,
		mode: "pending",
	});
	await assert.rejects(subscribe([], { room: "devops", grant: "revoked" }), /does not authorize/);
	await assert.rejects(subscribe([{ room: "secret" }], { room: "devops" }), /Could not verify/);
	await assert.rejects(subscribe([], { room: "  #" }), /Specify a channel/);
});

test("history extends the original subscription contract and refuses virtual targets before the remote read", async () => {
	assert.equal(SubscriptionsV1.fingerprint, "4b389916c2eec8a9");
	assert.equal(Subscriptions.version, 2);
	const history = subscriptionTools(() => "7").tools?.find((tool) => tool.name.endsWith("__history"));
	assert.ok(history);
	const calls: unknown[] = [];
	const remote = {
		history: async (input: unknown) => {
			calls.push(input);
			return "[]";
		},
	};
	const host = { root: (run: (ctx: object) => Promise<string>) => run({ get: () => remote }) };
	const context = withChordHost(host as unknown as Parameters<typeof withChordHost>[0], BACKGROUND_CONTEXT);
	for (const room of ["workspace:acme", "dm:acme", "#devops", "!not-an-id", ""]) {
		await assert.rejects(history.execute({ room }, api, context), /Matrix room ID/);
	}
	await history.execute({ room: source.room }, api, context);
	assert.deepEqual(calls, [{ room: source.room }]);
});

const all = { grant: "trusted:acme:all", room: "workspace:acme", label: "acme", allowWake: true };
const direct = { ...all, grant: "trusted:acme:dm", room: "dm:acme", label: "acme (DM)" };
const trusted = { ...source, grant: "trusted:acme:channel" };
const external = { ...source, grant: "trusted:acme-labs:channel", room: "!outside:test" };

test("one workspace or DM subscription forwards only its authorized target and the original filters", async () => {
	const filters = { mentioned: true, keyword: "更新", mode: "wake" };
	for (const target of [all, direct]) {
		const args = target === direct ? { workspace: "Acme", dm: true } : { workspace: "ACME" };
		assert.deepEqual(await subscribe([all, direct, source, external, trusted], { ...args, ...filters }), {
			room: target.room,
			grant: target.grant,
			...filters,
		});
	}
});

test("room selection respects the exact workspace and prefers trusted grants only for the same room", async () => {
	const selected = { room: trusted.room, grant: trusted.grant };
	assert.deepEqual(await subscribe([source, trusted, external], { workspace: "acme", room: "#devops" }), selected);
	assert.deepEqual(await subscribe([trusted, source], { room: "devops" }), selected);
	assert.deepEqual(await subscribe([source, trusted], { room: source.room }), selected);
	assert.deepEqual(await subscribe([source, trusted], { room: source.room, grant: source.grant }), {
		room: source.room,
		grant: source.grant,
	});
	await assert.rejects(subscribe([trusted, external], { room: "devops" }), /Multiple authorized/);
	const channel = { ...source, label: "acme" };
	assert.deepEqual(await subscribe([all, channel], { room: "acme" }), { room: source.room, grant: source.grant });
});

test("a scoped miss cannot fall back to a card, a different workspace, a legacy grant or a wider subscription", async () => {
	for (const args of [
		{ workspace: "unknown" },
		{ workspace: "acme", dm: true },
		{ workspace: "acme", room: source.room },
		{ workspace: "acme", room: "devops", grant: external.grant },
		{ workspace: "acme", room: "other" },
	]) {
		await assert.rejects(subscribe([source, all, external], args), /No authorized match/);
	}
	for (const args of [
		{},
		{ dm: true },
		{ workspace: "acme", room: "devops", dm: true },
		{ workspace: "acme", room: " " },
		{ workspace: " ", room: "devops" },
		{ room: "dm:acme" },
		{ workspace: "acme:other" },
	]) {
		await assert.rejects(subscribe([all, direct, trusted], args), /Specify|Use workspace|direct messages/);
	}
});

test("a GitHub source never borrows a Slack channel's permission, even for identical display names", async () => {
	const github = { ...source, label: "GitHub", grant: "github:room" };
	const slack = { ...trusted, label: "#github", room: "!channel:test" };
	assert.deepEqual(await subscribe([github, slack], { room: "GitHub" }), { room: github.room, grant: github.grant });
	assert.deepEqual(await subscribe([github, slack], { workspace: "acme", room: "GitHub" }), {
		room: slack.room,
		grant: slack.grant,
	});
	await assert.rejects(subscribe([slack], { room: "GitHub", grant: slack.grant }), /does not authorize/);
});

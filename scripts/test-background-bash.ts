import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import {
	BACKGROUND_CONTEXT as context,
	type Ctx,
	type PiRoamPrincipal,
	idOf,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import {
	attachTerminal,
	closeTerminal,
	Connection,
	listTerminals,
	makeWorkspace,
	openTerminal,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";

const root = await mkdtemp("/tmp/bg-roam-");
process.env.PI_CODING_AGENT_DIR = root;
const daemon = join(
	dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-env"))),
	"..",
	"bin",
	`pi-env-${process.platform}-${process.arch}`,
	"pi-env",
);
const scope = uuidv7();
const connect = () => new Connection({ command: ["/usr/bin/env", "-i", `HOME=${root}`, "PATH=/usr/bin:/bin", daemon] });
let machine = connect();
let server: TestServer | undefined;
const run = <T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => {
	assert.ok(server);
	return server.host.root(work, context);
};

async function sessionTarget() {
	assert.ok(server);
	const by = await owner(server, context);
	const workspace = await run(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(server, { workspace, by, script: ["Received task result."] }, context);
	return run(async (ctx) => {
		const things = await ctx.get(Things, {});
		const model = { provider, model: ids.model("faux-1"), thinking: "off" as const };
		const session = sessionOf(
			(
				await makeWorkspace(
					things,
					SessionWorkspace,
					{ workspace, name: "Background probe", input: { model }, by: { kind: "person", person: by.person } },
					ctx,
				)
			).workspace,
		);
		const agents = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(agents.list, (v) => v.rows.length > 0, within("agent", ctx))).rows;
		const thing = idOf(AgentKind, row);
		assert.ok(thing);
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
		const conversation = await until(agent.main, (v) => v !== null, within("conversation", ctx));
		assert.ok(conversation);
		return { session, conversation };
	});
}

type Target = Awaited<ReturnType<typeof sessionTarget>>;
async function deliver({ session, conversation, id }: Target & { id: string }, code: number) {
	await run(async (ctx) => {
		const control = await ctx.get(SessionControl, { session });
		await control.send(
			{
				conversation,
				text: `Task ${id} exited with code ${code}.`,
				author: { kind: "plugin", plugin: ids.plugin("geminixiang.bgprobe"), name: "Background task" },
				requestId: `bg:${id}:exit`,
				whenBusy: "followUp",
			},
			ctx,
		);
	});
}

async function checkReplies({ session, conversation }: Target, count: number) {
	for (let i = 0; i < 100; i++) {
		const result = await run(async (ctx) =>
			(await ctx.get(SessionControl, { session })).answer({ conversation, entries: 50 }, ctx),
		);
		if (result.state === "idle" && result.answers.length >= count) {
			assert.equal(result.answers.length, count);
			for (const answer of result.answers) {
				assert.equal(answer.author?.kind, "plugin");
				assert.equal(answer.author.plugin, "geminixiang.bgprobe");
				assert.equal(answer.text, "Received task result.");
			}
			return;
		}
		await delay(100);
	}
	assert.fail("No completion reply");
}

async function start(command: string, id: string) {
	const task = await openTerminal(machine, {
		cwd: root,
		argv: ["/bin/bash", "-c", command],
		cols: 100,
		rows: 24,
		keep: { scope, tag: id },
		onData: () => {},
	});
	assert.ok(task.kept);
	return { kept: task.kept, exited: task.exited, pid: task.pid };
}

async function waitForExit(pid: number) {
	for (let i = 0; i < 50; i++) {
		try {
			process.kill(pid, 0);
		} catch (error) {
			if (error instanceof Error && "code" in error && error.code === "ESRCH") return;
			throw error;
		}
		await delay(100);
	}
	assert.fail("Stopped task still running");
}

async function restart() {
	assert.ok(server);
	await machine.close();
	server = await server.restart(context);
	machine = connect();
}

try {
	server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	const target = await sessionTarget();
	const task = await start(
		"echo started; echo run >> count; for i in {1..300}; do if test -f release; then echo finished; exit 7; fi; sleep .1; done; exit 99",
		uuidv7(),
	);
	void task.exited.catch(() => {});
	const file = join(root, "task.json");
	const saved = { ...target, id: task.kept };
	await writeFile(file, JSON.stringify(saved));
	await restart();
	const record: unknown = JSON.parse(await readFile(file, "utf8"));
	assert.deepEqual(record, saved);
	const [live] = await listTerminals(machine, scope);
	assert.equal(live.id, record.id);
	assert.equal(live.exitCode, null);
	const output: Buffer[] = [];
	const attached = await attachTerminal(machine, {
		scope,
		id: record.id,
		onData: (bytes) => output.push(Buffer.from(bytes)),
	});
	assert.ok(attached.attached);
	assert.equal(attached.attached.skipped, 0);
	await writeFile(join(root, "release"), "");
	const code = await attached.exited;
	assert.equal(code, 7);
	assert.match(Buffer.concat(output).toString(), /started\s+finished/);
	assert.equal(await readFile(join(root, "count"), "utf8"), "run\n");
	console.log(
		"PASS: running command survived disconnection and server restart; output replayed, exit 7, one execution",
	);
	await deliver(record, code);
	await checkReplies(record, 1);
	await restart();
	const [done] = await listTerminals(machine, scope);
	assert.equal(done.exitCode, 7);
	await deliver(record, done.exitCode);
	await closeTerminal(machine, scope, record.id);
	const success = await start(
		"for i in {1..200}; do if test -f offline; then echo offline; exit 0; fi; sleep .05; done; exit 99",
		uuidv7(),
	);
	void success.exited.catch(() => {});
	await machine.close();
	await writeFile(join(root, "offline"), "");
	server = await server.restart(context);
	machine = connect();
	const [offline] = await listTerminals(machine, scope);
	assert.equal(offline.id, success.kept);
	assert.equal(offline.exitCode, 0);
	await deliver({ ...target, id: offline.id }, offline.exitCode);
	await checkReplies(target, 2);
	console.log(
		"PASS: two distinct exits woke the original conversation twice; duplicate after restart did not add a turn",
	);
	await closeTerminal(machine, scope, success.kept);
	const stopped = await start("sleep 30", uuidv7());
	void stopped.exited.catch(() => {});
	await closeTerminal(machine, scope, stopped.kept);
	assert.deepEqual(await listTerminals(machine, scope), []);
	await waitForExit(stopped.pid);
	console.log("PASS: stopped task removed from daemon");
} finally {
	try {
		for (const task of await listTerminals(machine, scope)) await closeTerminal(machine, scope, task.id);
	} finally {
		await machine.close();
		await server?.close(context);
		await rm(root, { recursive: true, force: true });
	}
}

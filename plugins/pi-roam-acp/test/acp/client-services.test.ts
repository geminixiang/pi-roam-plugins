import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { clientServices } from "../../acp/client-services.ts";

const sessionId = "fixture";
async function fixture(t: TestContext) {
	const base = await mkdtemp(join(tmpdir(), "acp-services-"));
	const folder = join(base, "workspace");
	await mkdir(folder);
	const services = clientServices(folder);
	t.after(async () => {
		services.close();
		await rm(base, { recursive: true, force: true });
	});
	return { base, folder, services };
}

test("file access requires a binding; close revokes even a resumed session's pending requests", async (t) => {
	const { folder, services: s } = await fixture(t);
	const request = { sessionId, path: join(folder, "example.txt") };
	await assert.rejects(s.readTextFile(request), /not active/);
	s.bind(sessionId);
	assert.throws(() => s.bind("other"));
	await assert.rejects(s.writeTextFile({ ...request, sessionId: "other", content: "bad" }));
	await s.writeTextFile({ ...request, content: "abc\r\n中文\r\nxyz" });
	assert.deepEqual(await s.readTextFile({ ...request, line: 2, limit: 1 }), { content: "中文\r\n" });
	await assert.rejects(s.readTextFile({ ...request, line: 0 }));
	const pending = s.writeTextFile({ ...request, content: "bad" });
	s.close();
	s.close();
	s.bind(sessionId);
	await assert.rejects(pending, /not active/);
	assert.equal((await s.readTextFile(request)).content, "abc\r\n中文\r\nxyz");
	await s.writeTextFile({ ...request, content: "short" });
	assert.equal(await readFile(request.path, "utf8"), "short");
});

test("reject escapes, symlinks, hardlinks, invalid UTF-8 and oversized files without overwriting", async (t) => {
	const { folder, base, services: s } = await fixture(t);
	s.bind(sessionId);
	const outside = join(base, "secret");
	await writeFile(outside, "untouched");
	const linked = join(folder, "linked"),
		alias = join(folder, "alias"),
		hard = join(folder, "hard");
	await symlink(outside, linked);
	await symlink(base, alias, "dir");
	await link(outside, hard);
	for (const path of [outside, "relative", linked, join(alias, "secret"), hard, `${folder}/../secret`]) {
		await assert.rejects(s.readTextFile({ sessionId, path }));
		await assert.rejects(s.writeTextFile({ sessionId, path, content: "bad" }));
	}
	assert.equal(await readFile(outside, "utf8"), "untouched");
	const path = join(folder, "large");
	await writeFile(path, Buffer.from([255]));
	await assert.rejects(s.readTextFile({ sessionId, path }));
	const content = "界".repeat(400000);
	await assert.rejects(s.writeTextFile({ sessionId, path, content }));
	await writeFile(path, content);
	await assert.rejects(s.readTextFile({ sessionId, path }), /exceeds/);
	await assert.rejects(s.createTerminal({ sessionId, cwd: alias, command: process.execPath }));
});

const command = process.execPath;
const hold = { sessionId, command, args: ["-e", "setTimeout(()=>{},15000)"] };

test("terminal uses literal argv and restricted env, reports exit, discards released IDs", async (t) => {
	const { services: s } = await fixture(t);
	s.bind(sessionId);
	const literal = "$(echo nope); *";
	process.env.ACP_FIXTURE_HIDDEN = "private";
	t.after(() => {
		delete process.env.ACP_FIXTURE_HIDDEN;
	});
	const id = await s.createTerminal({
		sessionId,
		command,
		args: [
			"-e",
			"process.stdout.write(JSON.stringify([process.argv[1],process.env.ACP_FIXTURE_HIDDEN,process.env.EXPLICIT]));process.exitCode=9",
			literal,
		],
		env: [{ name: "EXPLICIT", value: "ok" }],
	});
	const request = { sessionId, ...id };
	await assert.rejects(s.killTerminal({ ...request, sessionId: "other" }));
	const status = await s.waitForTerminalExit(request);
	assert.equal(status.exitCode, 9);
	assert.deepEqual(await s.terminalOutput(request), {
		output: JSON.stringify([literal, null, "ok"]),
		truncated: false,
		exitStatus: status,
	});
	await s.releaseTerminal(request);
	await assert.rejects(s.terminalOutput(request));
	await assert.rejects(s.createTerminal({ sessionId, command: "/missing/fixture" }));
});

test("terminal byte cap discloses omissions and keeps whole UTF-8 characters", async (t) => {
	const { services: s } = await fixture(t);
	s.bind(sessionId);
	const request = {
		sessionId,
		...(await s.createTerminal({
			sessionId,
			command,
			args: ["-e", 'process.stderr.write("abc界好!")'],
			outputByteLimit: 5,
		})),
	};
	await s.waitForTerminalExit(request);
	const result = await s.terminalOutput(request);
	assert.equal(result.output, "好!");
	assert.equal(result.truncated, true);
	assert.partialDeepStrictEqual(result, { _meta: { omittedBytes: 6 } });
});

test("kill, abort, release and reconnect clean up live terminal processes", { timeout: 5000 }, async (t) => {
	const { services: s } = await fixture(t);
	s.bind(sessionId);
	const killed = { sessionId, ...(await s.createTerminal(hold)) };
	await s.killTerminal(killed);
	assert.equal((await s.waitForTerminalExit(killed)).signal, "SIGKILL");
	const cancelled = { sessionId, ...(await s.createTerminal(hold)) };
	const controller = new AbortController();
	const waiting = s.waitForTerminalExit(cancelled, controller.signal);
	controller.abort();
	await assert.rejects(waiting, { name: "AbortError" });
	await s.releaseTerminal({ sessionId, ...(await s.createTerminal(hold)) });
	const closing = { sessionId, ...(await s.createTerminal(hold)) };
	const pending = s.waitForTerminalExit(closing);
	s.close();
	s.bind("next");
	await assert.rejects(pending, /not active/);
	await assert.rejects(s.terminalOutput({ ...closing, sessionId: "next" }));
	await assert.rejects(s.createTerminal(hold));
});

test("byte ring wraps across repeated writes; larger requested limits do not lift the service cap", async (t) => {
	const { services: s } = await fixture(t);
	s.bind(sessionId);
	const request = {
		sessionId,
		...(await s.createTerminal({
			sessionId,
			command,
			args: ["-e", 'process.stdout.write("a".repeat(1024*1024)+"tail")'],
			outputByteLimit: 2 ** 24,
		})),
	};
	await s.waitForTerminalExit(request);
	const result = await s.terminalOutput(request);
	assert.equal(result.output.length, 1024 * 1024);
	assert.ok(result.output.endsWith("tail"));
	assert.partialDeepStrictEqual(result, { truncated: true, _meta: { omittedBytes: 4 } });
});

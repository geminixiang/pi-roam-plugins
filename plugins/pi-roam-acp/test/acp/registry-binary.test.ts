import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test, type TestContext } from "node:test";
import { promisify } from "node:util";
import { binarySupported, installBinary } from "../../acp/registry-binary.ts";

const payload = "inert synthetic content";
const origin = "https://github.com/example/acp/releases/download/v1/";
function binary(bytes: Uint8Array | string, asset = "tool", cmd = "./tool") {
	return { archive: origin + asset, cmd, sha256: createHash("sha256").update(bytes).digest("hex") };
}
async function fixture(t: TestContext) {
	const folder = await mkdtemp(join(tmpdir(), "acp-binary-"));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const root = join(folder, "cache");
	await mkdir(join(folder, "bin"));
	await writeFile(join(folder, "bin", "tool"), payload);
	await writeFile(join(folder, "other"), "unrelated");
	async function archive(...args: string[]) {
		await promisify(execFile)("/usr/bin/tar", args, { cwd: folder, env: { PATH: "/usr/bin:/bin" } });
		return new Uint8Array(await readFile(join(folder, "fixture")));
	}
	return { folder, root, archive };
}

test("reject malformed commands, bundles, untrusted URLs and missing pins before IO", async (t) => {
	const fetcher = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected request"));
	const good = binary(payload, "tool.zip");
	assert.ok(binarySupported({ ...good, cmd: "./kirocli/bin/kiro-cli" }));
	for (const cmd of [
		"",
		".",
		"./",
		"..",
		"../tool",
		"bin/../tool",
		"/tool",
		"bin\\tool",
		"a//tool",
		"--help",
		"tool*",
		"tool;id",
		"x.app/Contents/MacOS/tool",
		"tool\n",
	]) {
		assert.equal(binarySupported({ ...good, cmd }), false, cmd);
	}
	for (const archive of [
		"http://github.com/tool.zip",
		"https://github.com.other.invalid/tool.zip",
		"https://user@github.com/tool.zip",
		"https://github.com:8000/tool.zip",
		"https://github.com/../tool.zip",
		"https://storage.googleapis.com/other/tool.zip",
	]) {
		await assert.rejects(installBinary(tmpdir(), { ...good, archive }), /Unsupported/);
	}
	assert.equal(binarySupported({ ...good, sha256: "" }), false);
	assert.equal(fetcher.mock.callCount(), 0);
});

test("raw install follows approved redirects, retries 503 once, and checks the cache on reuse", async (t) => {
	const { root } = await fixture(t);
	const b = binary(payload);
	const responses = [
		new Response(null, { status: 503 }),
		Response.redirect("https://release-assets.githubusercontent.com/example"),
		new Response(payload),
	];
	const fetcher = t.mock.method(globalThis, "fetch", (_url: URL, init: RequestInit) => {
		assert.equal(init.redirect, "manual");
		assert.ok(init.signal);
		return responses.shift();
	});
	const [one, two] = await Promise.all([installBinary(root, b), installBinary(root, b)]);
	assert.equal(one, two);
	assert.equal(await readFile(one, "utf8"), payload);
	assert.equal((await stat(one)).mode & 0o777, 0o700);
	assert.equal(await installBinary(root, b), one);
	assert.equal(fetcher.mock.callCount(), 3);
	await writeFile(one, "modified");
	await assert.rejects(installBinary(root, b), /checksum/);
});

test("failed installs never publish a file or poison subsequent attempts", async (t) => {
	const { root } = await fixture(t);
	const responses = [
		Response.redirect("https://untrusted.invalid/tool"),
		new Response("wrong"),
		new Response(""),
		new Response(payload, { headers: { "content-length": "1000000000" } }),
		new Response(payload),
	];
	t.mock.method(globalThis, "fetch", () => responses.shift());
	const b = binary(payload);
	for (const error of [/redirect/, /SHA-256/, /Empty/, /oversized/]) {
		await assert.rejects(installBinary(root, b), error);
		assert.deepEqual(await readdir(root), []);
	}
	assert.equal(await readFile(await installBinary(root, b), "utf8"), payload);
});

for (const [extension, args] of [
	["tar.gz", ["-czf", "fixture"]],
	["tar.bz2", ["-cjf", "fixture"]],
	["zip", ["-cf", "fixture", "--format", "zip"]],
] as const) {
	test(
		`install only the named nested ${extension} member`,
		{ skip: extension === "zip" && process.platform !== "darwin" },
		async (t) => {
			const { root, archive } = await fixture(t);
			const data = await archive(...args, "./bin/tool", "other");
			t.mock.method(globalThis, "fetch", () => new Response(data));
			const file = await installBinary(root, binary(data, "bundle." + extension, "./bin/tool"));
			assert.equal(basename(file), "tool");
			assert.equal(await readFile(file, "utf8"), payload);
			assert.deepEqual(
				(await readdir(root, { recursive: true })).filter((name) => name.includes("other")),
				[],
			);
		},
	);
}

test("archive links, duplicate matches, traversal and missing members fail closed", async (t) => {
	const { root, folder, archive } = await fixture(t);
	await symlink("other", join(folder, "tool"));
	let data: Uint8Array<ArrayBuffer>;
	t.mock.method(globalThis, "fetch", () => new Response(data));
	const cases = [
		["tool"],
		["other"],
		["bin/tool", "bin/tool"],
		[
			process.platform === "darwin" ? "-s" : "--transform",
			process.platform === "darwin" ? ",other,../other," : "s,other,../other,",
			"bin/tool",
			"other",
		],
	];
	for (const args of cases) {
		data = await archive("-czf", "fixture", ...args);
		const b = binary(data, "fixture.tar.gz", args[0] === "tool" ? "./tool" : "./bin/tool");
		await assert.rejects(installBinary(root, b));
		assert.deepEqual(await readdir(root), []);
	}
});

import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { installPackage } from "../../acp/registry-packages.ts";

const mock = `#!/usr/bin/env node
import { appendFileSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join, dirname, basename } from "node:path";
const args = process.argv.slice(2);
const spec = args.at(-1)!;
const dir = process.cwd();
const { HOME, UV_TOOL_DIR, UV_TOOL_BIN_DIR, NPM_TOKEN, UV_INDEX_URL, NODE_OPTIONS } = process.env;
appendFileSync(
	join(dirname(process.argv[1]), "calls"),
	JSON.stringify({ args, dir, HOME, NPM_TOKEN, UV_INDEX_URL, NODE_OPTIONS }) + "\\n",
);
function file(target: string) {
	mkdirSync(dirname(target), { recursive: true });
	writeFileSync(target, "executable", { mode: 0o755 });
	return target;
}
if (spec.startsWith("fail")) {
	console.error("secret diagnostic");
	process.exit(17);
}
if (args[0] === "tool") {
	const name = spec.split("==")[0];
	mkdirSync(UV_TOOL_BIN_DIR!, { recursive: true });
	const executable = file(join(UV_TOOL_DIR!, name, "bin", name));
	symlinkSync(name === "escape" ? process.execPath : executable, join(UV_TOOL_BIN_DIR!, name));
	symlinkSync(executable, join(UV_TOOL_BIN_DIR!, "other"));
} else {
	const split = spec.lastIndexOf("@");
	const name = spec.slice(0, split);
	const base = basename(name);
	const version = spec.slice(split + 1);
	const modules = join(args[args.indexOf("--prefix") + 1], "node_modules");
	const pkg = join(modules, name);
	const bin = join(modules, ".bin");
	mkdirSync(bin, { recursive: true });
	const target = file(join(pkg, "actual"));
	const alt = file(join(pkg, "other"));
	const variants: Record<string, unknown> = {
		single: "actual",
		different: { alternative: "actual" },
		aliases: { first: "actual", second: "actual" },
		ambiguous: { foo: "other", bar: "actual" },
		traversal: { traversal: "../outside" },
		invalid: { "../bad": "actual" },
		linked: { linked: "link" },
	};
	const bins = variants[base] ?? { other: "other", [base]: "actual" };
	writeFileSync(
		join(pkg, "package.json"),
		JSON.stringify({ name, version: base === "wrong" ? "1.2.0" : version, bin: bins }),
	);
	symlinkSync(process.execPath, join(pkg, "link"));
	symlinkSync(
		base === "mismatch" ? alt : target,
		join(bin, base === "different" ? "alternative" : base === "aliases" ? "first" : base),
	);
}
`;

async function fixture(t: TestContext) {
	const folder = await mkdtemp(path.join(tmpdir(), "registry runner-"));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const runner = path.join(folder, "mock runner.ts");
	await writeFile(runner, mock, { mode: 0o700 });
	const root = path.join(folder, "cache with spaces");
	const install = (spec: string, kind: "uvx" | "npx" = "npx") => installPackage(root, { kind, package: spec }, runner);
	const calls = async () =>
		(await readFile(path.join(folder, "calls"), "utf8"))
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line) as { args: string[]; dir: string; HOME: string });
	return { install, calls, root };
}

it("rejects non-registry, unpinned and unsafe package specs before any install", async (t) => {
	const { install, root } = await fixture(t);
	for (const spec of [
		"pkg",
		"pkg@latest",
		"pkg@^1.2.3",
		"@scope/../bin@1.0.0",
		"pkg@1.2.3;id",
		"--flag@1.2.3",
		"file:/tmp/x@1.2.3",
		"https://example.org/tool@1.2.3",
		"pkg@01.2.3",
		"pkg@1.2.3\n",
	]) {
		await assert.rejects(install(spec), /pinned/);
		await assert.rejects(install(spec, "uvx"), /pinned/);
	}
	await assert.rejects(install("pkg==1.2.*", "uvx"), /pinned/);
	await assert.rejects(installPackage(root, { kind: "npx", package: "pkg@1.2.3" }, "npm"), /absolute/);
	await assert.rejects(readdir(root), { code: "ENOENT" });
	await symlink(".", root);
	await assert.rejects(install("pkg@1.2.3"), /Unsafe/);
});

it("isolates npm, selects the package's own bin and reuses an atomic cache per scope and version", async (t) => {
	const { install, calls } = await fixture(t);
	const env = { NPM_TOKEN: process.env.NPM_TOKEN, UV_INDEX_URL: process.env.UV_INDEX_URL };
	t.after(() => {
		for (const [key, value] of Object.entries(env)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	});
	process.env.NPM_TOKEN = "private";
	process.env.UV_INDEX_URL = "private";
	const spec = "@scope/cli@1.2.3";
	const [one, two] = await Promise.all([install(spec), install(spec)]);
	assert.equal(one, two);
	assert.equal(await install(spec), one);
	assert.equal(path.basename(one), "actual");
	assert.ok(path.isAbsolute(one));
	assert.notEqual(await install("@other/cli@1.2.3"), one);
	assert.notEqual(await install("@scope/cli@1.2.4"), one);
	const records = await calls();
	assert.equal(records.length, 3);
	const { args, dir, HOME } = records[0];
	assert.equal(dir, HOME);
	assert.deepEqual(Object.keys(records[0]), ["args", "dir", "HOME"]);
	assert.deepEqual(args.slice(0, 3), ["install", "--prefix", dir]);
	for (const flag of ["--ignore-scripts", "--no-fund", "--no-audit", spec]) assert.ok(args.includes(flag));
});

it("accepts single, renamed and aliased npm bins and rejects ambiguous or escaped entries", async (t) => {
	const { install } = await fixture(t);
	for (const name of ["single", "different", "aliases"])
		assert.equal(path.basename(await install(`${name}@1.0.0`)), "actual");
	for (const name of ["ambiguous", "traversal", "invalid", "linked", "wrong", "mismatch"])
		await assert.rejects(install(`${name}@1.0.0`), /unambiguous|Invalid|outside|match/);
});

it("normalizes both registry uvx pins, keeps absolute venv paths valid and disables building sdists", async (t) => {
	const { install, calls } = await fixture(t);
	const file = await install("demo@1.2.3", "uvx");
	assert.equal(await install("demo==1.2.3", "uvx"), file);
	const records = await calls();
	assert.equal(records.length, 1);
	const { args, dir } = records[0];
	assert.deepEqual(args.slice(0, 2), ["tool", "install"]);
	for (const flag of ["--no-config", "--no-cache", "--no-build", "--no-python-downloads", "demo==1.2.3"])
		assert.ok(args.includes(flag));
	assert.equal(file, path.join(dir, "tools/demo/bin/demo"));
	assert.equal(await readFile(file, "utf8"), "executable");
	assert.notEqual(await install("demo@1.2.3"), file);
	await assert.rejects(install("escape@1.2.3", "uvx"), /outside/);
});

it("does not publish failed installs, disclose runner output, or follow a replaced cache link", async (t) => {
	const { install, calls, root } = await fixture(t);
	for (let attempt = 0; attempt < 2; attempt++)
		await assert.rejects(
			install("fail@1.0.0"),
			(error) => error instanceof Error && error.message.includes("17") && !error.message.includes("secret"),
		);
	assert.deepEqual(await readdir(root), []);
	await install("demo@1.0.0");
	const key = (await readdir(root, { withFileTypes: true })).find((entry) => entry.isSymbolicLink());
	assert.ok(key);
	const link = path.join(root, key.name);
	await unlink(link);
	await symlink("..", link);
	await assert.rejects(install("demo@1.0.0"), /cache link/);
	assert.equal((await calls()).length, 3);
});

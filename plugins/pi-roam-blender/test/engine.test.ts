import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { runBlender } from "../engine.ts";

const fixture = `#!/usr/bin/env node
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const args = process.argv.slice(2);
const [source,filename,camera] = args.slice(args.indexOf('--') + 1);
for(const flag of ['--factory-startup','--background','--disable-autoexec','--offline-mode']) assert(args.indexOf(flag)>=0 && args.indexOf(flag)<args.indexOf('--python-expr'));
assert(!args[args.indexOf('--python-expr')+1].includes(source));
writeFileSync(filename, JSON.stringify([source,JSON.parse(camera)]));
console.log('ROAM_PROGRESS 20');
if(filename==='result.png') setTimeout(()=>process.exit(1),5000);
else console.log('ROAM_PROGRESS 99');
`;

async function setup(t: TestContext) {
	const dir = await mkdtemp(join(tmpdir(), "blender-test-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const binary = join(dir, "blender.ts");
	await writeFile(binary, fixture, { mode: 0o700 });
	const source = join(dir, `house ' $() 漢字.blend`);
	await writeFile(source, "original");
	const output = join(dir, "preview.glb");
	const signal = AbortSignal.timeout(10000);
	const progress = t.mock.fn<(percent: number) => void>();
	return { binary, source, output, signal, progress };
}

test(
	"passes paths as data and never replaces an existing destination",
	{ skip: process.platform === "win32" },
	async (t) => {
		const options = await setup(t);
		await runBlender(options);
		assert.deepEqual(
			options.progress.mock.calls.map((call) => call.arguments[0]),
			[20, 99],
		);
		assert.equal(await readFile(options.output, "utf8"), JSON.stringify([options.source, null]));
		await writeFile(options.output, "existing");
		await assert.rejects(runBlender(options), { code: "EEXIST" });
		assert.equal(await readFile(options.output, "utf8"), "existing");
		assert.equal(await readFile(options.source, "utf8"), "original");
	},
);

test(
	"cancel on progress stops the process and discards partial files",
	{ skip: process.platform === "win32" },
	async (t) => {
		const options = await setup(t);
		const controller = new AbortController();
		const output = options.output + ".png";
		await assert.rejects(
			runBlender({ ...options, output, signal: controller.signal, progress: () => controller.abort() }),
			{ name: "AbortError" },
		);
		assert.deepEqual((await readdir(dirname(output))).toSorted(), ["blender.ts", `house ' $() 漢字.blend`]);
	},
);

test("rejects invalid viewport values before spawning", async (t) => {
	const options = await setup(t);
	const camera = { position: [1, 2, 3], quaternion: [0, 0, 0, 1], aspect: 1.5, fov: 55 };
	for (const invalid of [
		{ position: [1, 2] },
		{ position: [NaN, 0, 1] },
		{ quaternion: [0, 0, 0, 0] },
		{ aspect: Infinity },
		{ fov: 180 },
	]) {
		await assert.rejects(
			runBlender({ ...options, output: options.output + ".png", camera: { ...camera, ...invalid } }),
			/Invalid viewport camera/,
		);
	}
});

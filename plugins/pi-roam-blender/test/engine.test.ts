import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Mesh } from "three";
import { glazing } from "../glazing.ts";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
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
		assert.equal(await readFile(options.output, "utf8"), JSON.stringify([options.source, { camera: null }]));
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

test("passes scene names and ceiling flags only as JSON data", { skip: process.platform === "win32" }, async (t) => {
	const options = await setup(t);
	const sceneName = `天花板 " ' --python-expr`;
	await runBlender({ ...options, sceneName, ceiling: true });
	assert.deepEqual(JSON.parse(await readFile(options.output, "utf8")), [
		options.source,
		{ camera: null, sceneName, ceiling: true },
	]);
	await assert.rejects(runBlender({ ...options, sceneName: "x\0y" }), /Invalid scene name/);
});

const createScene = String.raw`
import bpy, sys
bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene
s.name='Room'
s.unit_settings.system='METRIC'
s.unit_settings.scale_length=0.01
bpy.ops.mesh.primitive_cube_add(location=(0,0,45))
base=bpy.context.object
base.name='Floor'
base.scale=(300,250,5)
ceiling=bpy.data.collections.new('Ceilings')
s.collection.children.link(ceiling)
for name in ['Panel', '圖例', 'Annotation']:
    obj=base.copy()
    obj.name=name
    obj['glazing']='frost'
    obj['preview_alpha']=0.47
    obj['private_note']='must_not_export'
    obj.location.z=300
    ceiling.objects.link(obj)
ceiling.hide_render=True
bpy.context.view_layer.layer_collection.children[ceiling.name].exclude=True
other=bpy.data.scenes.new('Alternative')
other.collection.objects.link(obj)
for i,opacity in enumerate([0.29,0.48]):
    pane=base.copy()
    pane.name='Window'+str(i)
    pane['glazing']='semi'
    pane['preview_alpha']=opacity
    other.collection.objects.link(pane)
windows=bpy.data.scenes.new('Windows')
mesh=bpy.data.meshes.new('PaneGeometry')
mesh.from_pydata([(0,0,0),(1,0,0),(1,0,1),(0,0,1),(1,0,2),(0,0,2)],[],[(3,2,4,5),(0,1,2,3)])
for style,alpha in [('semi',0.29),('frost',0.52)]:
    mat=bpy.data.materials.new('PrivateGlass'+style)
    mat['glazing']=style
    mat['preview_alpha']=alpha
    mat['private_note']='must_not_export'
    mesh.materials.append(mat)
mesh.polygons[0].material_index=1
mesh.polygons[1].material_index=0
for i in range(2):
    obj=bpy.data.objects.new('TwoPanes'+str(i),mesh)
    obj['glazing']='semi'
    obj['preview_alpha']=0.29 if i==0 else 0.7
    obj.location.x=i*2
    windows.collection.objects.link(obj)
bpy.ops.wm.save_as_mainfile(filepath=sys.argv[-1])
`;

const blender = process.env.BLENDER_TEST_BINARY;
test("real Blender preserves units and isolates hidden ceiling meshes per scene", { skip: !blender }, async (t) => {
	if (!blender) return;
	const dir = await mkdtemp(join(tmpdir(), "blender-real-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const source = join(dir, "room.blend");
	await promisify(execFile)(
		blender,
		[
			"--background",
			"--factory-startup",
			"--disable-autoexec",
			"--offline-mode",
			"--python-exit-code",
			"1",
			"--python-expr",
			createScene,
			"--",
			source,
		],
		{ cwd: dir, env: { HOME: dir, TMPDIR: dir, PATH: process.env.PATH } },
	);
	const original = await readFile(source);
	const options = {
		binary: blender,
		source,
		signal: AbortSignal.timeout(40000),
		progress: t.mock.fn<(percent: number) => void>(),
	};
	async function preview(sceneName: string) {
		const output = join(dir, sceneName + ".glb");
		await runBlender({ ...options, sceneName, output });
		const bytes = await readFile(output);
		return JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
	}
	const room = await preview("Room");
	const extras = room.scenes[room.scene].extras;
	assert.equal(extras.roamScene, "Room");
	assert.deepEqual(extras.roamScenes, ["Alternative", "Room", "Windows"]);
	assert.equal(extras.roamFloor, 50);
	assert.ok(Math.abs(extras.roamUnit - 0.01) < 1e-8);
	assert.equal(room.nodes.length, 2);
	const panel = room.nodes.find((node: { name: string }) => node.name === "Panel");
	assert.equal(panel.extras.roamCeiling, true);
	assert.equal(panel.extras.roamGlazing, "frost");
	assert.ok(Math.abs(panel.extras.roamAlpha - 0.47) < 1e-6);
	assert.doesNotMatch(JSON.stringify(room), /must_not_export|private_note/);
	assert.equal(panel.translation[1], 300);
	const other = await preview("Alternative");
	assert.equal(other.nodes.length, 3);
	for (const [i, alpha] of [0.29, 0.48].entries()) {
		const pane = other.nodes.find((n: { name: string }) => n.name === `Window${i}`);
		assert.equal(pane.extras.roamGlazing, "semi");
		assert.ok(Math.abs(pane.extras.roamAlpha - alpha) < 1e-6);
	}
	assert.equal(other.nodes[0].extras.roamCeiling, undefined);
	const windows = await preview("Windows");
	assert.doesNotMatch(JSON.stringify(windows), /PrivateGlass|must_not_export|private_note/);
	assert.equal(windows.nodes.length, 2);
	for (const node of windows.nodes) {
		const pieces = windows.meshes[node.mesh].primitives;
		assert.equal(pieces.length, 2);
		for (const primitive of pieces) {
			const low = windows.accessors[primitive.attributes.POSITION].min[1] === 0;
			const hints = windows.materials[primitive.material].extras;
			assert.equal(hints.roamGlazing, low ? "semi" : "frost");
			assert.ok(Math.abs(hints.roamAlpha - (low ? 0.29 : 0.52)) < 1e-6);
		}
	}
	const binary = await readFile(join(dir, "Windows.glb"));
	const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(binary).buffer, "");
	const alpha: number[] = [];
	gltf.scene.traverse((node) => {
		if (!(node instanceof Mesh)) return;
		const reset = glazing(node);
		assert.ok(reset);
		alpha.push(Number(node.material.opacity.toFixed(2)));
		reset();
	});
	assert.deepEqual(
		alpha.toSorted((a, b) => a - b),
		[0.29, 0.29, 0.52, 0.52],
	);
	await assert.rejects(preview("Missing"), /Blender failed/);
	assert.deepEqual(await readFile(source), original);
});

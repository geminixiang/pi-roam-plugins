import { spawn } from "node:child_process";
import { link, mkdtemp, rm } from "node:fs/promises";
import { dirname, extname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import type { Camera } from "./contract.ts";

const blenderScript = String.raw`
import bpy, json, math, os, re, struct, sys
from mathutils import Quaternion, Vector

source, filename, payload = sys.argv[sys.argv.index('--') + 1:]
path = os.path.abspath(filename)
options = json.loads(payload)
camera = options['camera']

def progress(percent):
    print('ROAM_PROGRESS', percent, flush=True)

progress(5)
if 'FINISHED' not in bpy.ops.wm.open_mainfile(filepath=source, load_ui=False, use_scripts=False):
    raise RuntimeError('Cannot open blend')
if 'sceneName' in options:
    bpy.context.window.scene = bpy.data.scenes[options['sceneName']]
s = bpy.context.scene
r = s.render
r.use_compositing = False
r.use_sequencer = False
r.use_multiview = False
r.use_border = False
r.use_freestyle = False
r.filepath = os.getcwd() + os.sep
s.use_nodes = False
progress(20)

ceiling = re.compile(r'天花|吊頂|吊顶|天井板|ceilings?(?![a-z])', re.I)
annotation = re.compile(r'圖例|图例|標註|标注|標注|註解|注释|文字|尺寸|說明|说明|legend|annotat|label|dimension|reference|guide|text', re.I)
floor = re.compile(r'地板|地坪|地面|樓板|楼板|floor(?![a-z])|ground(?![a-z])', re.I)

def hidden_ceilings(collection, overhead=False):
    if annotation.search(collection.name):
        return
    overhead = overhead or ceiling.search(collection.name)
    for obj in collection.objects:
        if obj.type != 'MESH' or annotation.search(obj.name):
            continue
        if (overhead or ceiling.search(obj.name)) and not obj.visible_get():
            yield obj
    for child in collection.children:
        yield from hidden_ceilings(child, overhead)

def reveal_ceilings():
    objects = set(hidden_ceilings(s.collection))
    if objects:
        layer = bpy.context.view_layer
        for obj in objects:
            if obj.name not in s.collection.objects:
                s.collection.objects.link(obj)
            obj.hide_viewport = False
            obj.hide_render = False
        layer.update()
        for obj in objects:
            obj.hide_set(False, view_layer=layer)
        layer.update()
    return {obj.name for obj in objects}

def floor_height():
    largest = 0
    height = 0
    for obj in s.objects:
        if obj.type != 'MESH' or not obj.visible_get():
            continue
        if not floor.search(obj.name) and not any(floor.search(c.name) for c in obj.users_collection):
            continue
        x,y,z = zip(*(obj.matrix_world @ Vector(point) for point in obj.bound_box))
        width, depth = max(x)-min(x), max(y)-min(y)
        if width * depth > largest and max(z)-min(z) < min(width, depth):
            largest = width * depth
            height = max(z)
    return height

def glass_hints(source, target):
    style = source.get('glazing')
    if isinstance(style, str) and style in ('clear','semi','frost','pattern','tint'):
        target.setdefault('extras', {})['roamGlazing'] = style
    alpha = source.get('preview_alpha')
    if type(alpha) in (int, float) and 0 <= alpha <= 1:
        target.setdefault('extras', {})['roamAlpha'] = alpha

def preview():
    height = floor_height()
    ceilings = reveal_ceilings()
    result = bpy.ops.export_scene.gltf(filepath=path, check_existing=False, export_format='GLB',
        use_active_scene=True, use_visible=True, export_cameras=True, export_lights=True,
        export_apply=True, export_yup=True, export_animations=False, export_current_frame=True,
        export_extras=False, export_keep_originals=False, export_image_format='AUTO')
    if 'FINISHED' not in result:
        raise RuntimeError('Export failed')
    progress(90)
    with open(path, 'rb+') as f:
        magic, version, size, length, kind = struct.unpack('<4sIII4s', f.read(20))
        if magic != b'glTF' or version != 2 or kind != b'JSON':
            raise RuntimeError('Invalid GLB')
        gltf = json.loads(f.read(length))
        for section in ('buffers', 'images'):
            if any('uri' in item for item in gltf.get(section, [])):
                raise RuntimeError('Non-embedded asset')
        for material in gltf.get('materials', []):
            name = material.pop('name', None)
            source_material = bpy.data.materials.get(name) if name else None
            if source_material is not None:
                glass_hints(source_material, material)
        for node in gltf.get('nodes', []):
            if 'name' in node:
                node.setdefault('extras', {})['roamName'] = node['name']
                obj = s.objects.get(node['name'])
                if obj is not None and obj.type == 'MESH':
                    glass_hints(obj, node)
                if node['name'] in ceilings:
                    node['extras']['roamCeiling'] = True
        extras = gltf['scenes'][gltf.get('scene', 0)].setdefault('extras', {})
        extras.update(roamScenes=list(bpy.data.scenes.keys()), roamScene=s.name,
            roamFloor=height, roamUnit=s.unit_settings.scale_length)
        if s.camera:
            extras['roamCamera'] = s.camera.name
        data = json.dumps(gltf, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()
        data += b' ' * (-len(data) % 4)
        binary = f.read()
        f.seek(0)
        f.write(struct.pack('<4sIII4s', magic, version, 20 + len(data) + len(binary), len(data), kind))
        f.write(data)
        f.write(binary)
        f.truncate()

def still():
    if camera:
        if options.get('ceiling'):
            reveal_ceilings()
        lens = bpy.data.cameras.new('Roam')
        obj = bpy.data.objects.new('Roam', lens)
        s.collection.objects.link(obj)
        x, y, z = camera['position']
        obj.location = (x, -z, y)
        x, y, z, w = camera['quaternion']
        obj.rotation_mode = 'QUATERNION'
        obj.rotation_quaternion = Quaternion((1,0,0), math.pi / 2) @ Quaternion((w,x,y,z)).normalized()
        lens.sensor_fit = 'VERTICAL'
        lens.sensor_height = 36
        lens.lens = lens.sensor_height / (2 * math.tan(math.radians(camera['fov']) / 2))
        lens.clip_start = 0.001
        lens.clip_end = 100000
        s.camera = obj
        aspect = camera['aspect']
        r.pixel_aspect_x = r.pixel_aspect_y = 1
    else:
        if not s.camera:
            print('ROAM_NO_CAMERA', flush=True)
            raise RuntimeError('Missing camera')
        aspect = r.resolution_x / r.resolution_y
    r.resolution_x = max(4, round(960 * min(1, aspect)))
    r.resolution_y = max(4, round(960 * min(1, 1 / aspect)))
    r.resolution_percentage = 100
    r.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = 8
    s.cycles.max_bounces = 4
    s.cycles.use_denoising = True
    for layer in s.view_layers:
        layer.samples = 0
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_depth = '8'
    r.image_settings.color_mode = 'RGBA'
    r.use_stamp = False
    progress(30)
    if 'FINISHED' not in bpy.ops.render.render(write_still=False):
        raise RuntimeError('Render failed')
    progress(95)
    bpy.data.images['Render Result'].save_render(path, scene=s)

if filename.endswith('.glb'):
    preview()
else:
    still()
progress(99)
`;

type Options = {
	binary: string;
	source: string;
	output: string;
	camera?: Camera;
	sceneName?: string;
	ceiling?: boolean;
	signal: AbortSignal;
	progress: (percent: number) => void;
};

function cameraPayload(camera?: Camera) {
	if (camera === undefined) return null;
	const { position, quaternion, aspect, fov } = camera;
	if (
		!Array.isArray(position) ||
		position.length !== 3 ||
		!Array.isArray(quaternion) ||
		quaternion.length !== 4 ||
		![...position, ...quaternion, fov, aspect].every(Number.isFinite) ||
		position.some((n) => Math.abs(n) > 1e8) ||
		Math.abs(Math.hypot(...quaternion) - 1) > 0.01 ||
		aspect < 0.05 ||
		aspect > 20 ||
		fov < 1 ||
		fov > 170
	)
		throw new Error("Invalid viewport camera");
	return { position, quaternion, aspect, fov };
}

function execute({ binary, source, signal, progress }: Options, cwd: string, filename: string, payload: string) {
	return new Promise<void>((resolve, reject) => {
		signal.throwIfAborted();
		const child = spawn(
			binary,
			[
				"--background",
				"--factory-startup",
				"--offline-mode",
				"--disable-autoexec",
				"--threads",
				"4",
				"--python-exit-code",
				"1",
				"--python-expr",
				blenderScript,
				"--",
				source,
				filename,
				payload,
			],
			{
				cwd,
				stdio: ["ignore", "pipe", "ignore"],
				env: { HOME: cwd, PATH: process.env.PATH, TMPDIR: cwd, LANG: "en_US.UTF-8" },
			},
		);
		const cancel = () => {
			child.kill("SIGKILL");
		};
		signal.addEventListener("abort", cancel, { once: true });
		let failure: unknown;
		let last = 0;
		child.on("error", (error) => {
			failure = error;
		});
		const lines = createInterface({ input: child.stdout });
		lines.on("line", (line) => {
			if (signal.aborted || failure) return;
			if (line === "ROAM_NO_CAMERA") failure = new Error("No active scene camera. Render the viewport instead.");
			const marker = /^ROAM_PROGRESS (\d+)$/.exec(line);
			const sample = /Sample (\d+)\/8\b/.exec(line);
			const percent = marker ? Number(marker[1]) : sample ? 30 + Number(sample[1]) * 8 : 0;
			if (percent > last && percent < 100) {
				last = percent;
				try {
					progress(percent);
				} catch (error) {
					failure = error;
					cancel();
				}
			}
		});
		child.once("close", (code) => {
			signal.removeEventListener("abort", cancel);
			if (signal.aborted) reject(signal.reason);
			else if (failure) reject(failure);
			else if (code !== 0 || last !== 99) reject(new Error(`Blender failed (exit ${code}).`));
			else resolve();
		});
	});
}

export async function runBlender(options: Options): Promise<void> {
	const { source, output, signal, camera } = options;
	signal.throwIfAborted();
	const extension = extname(output);
	if (!isAbsolute(source) || !isAbsolute(output) || ![".glb", ".png"].includes(extension))
		throw new Error("Expected absolute paths and GLB or PNG output");
	const { sceneName, ceiling } = options;
	if (sceneName !== undefined && (typeof sceneName !== "string" || !sceneName || sceneName.includes("\0")))
		throw new Error("Invalid scene name");
	const payload = JSON.stringify({ camera: cameraPayload(camera), sceneName, ceiling });
	const cwd = await mkdtemp(join(dirname(output), ".blender-"));
	try {
		const filename = "result" + extension;
		await execute(options, cwd, filename, payload);
		signal.throwIfAborted();
		await link(join(cwd, filename), output);
	} finally {
		await rm(cwd, { recursive: true, force: true });
	}
}

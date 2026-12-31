import { spawn } from "node:child_process";
import { link, mkdtemp, rm } from "node:fs/promises";
import { dirname, extname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import type { Camera } from "./contract.ts";

const blenderScript = String.raw`
import bpy, json, math, os, struct, sys
from mathutils import Quaternion

source, filename, payload = sys.argv[sys.argv.index('--') + 1:]
path = os.path.abspath(filename)
camera = json.loads(payload)

def progress(percent):
    print('ROAM_PROGRESS', percent, flush=True)

progress(5)
if 'FINISHED' not in bpy.ops.wm.open_mainfile(filepath=source, load_ui=False, use_scripts=False):
    raise RuntimeError('Cannot open blend')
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

def preview():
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
        for node in gltf.get('nodes', []):
            if 'name' in node:
                node.setdefault('extras', {})['roamName'] = node['name']
        if s.camera:
            gltf['scenes'][gltf.get('scene', 0)].setdefault('extras', {})['roamCamera'] = s.camera.name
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
	signal: AbortSignal;
	progress: (percent: number) => void;
};

function cameraPayload(camera?: Camera) {
	if (camera === undefined) return "null";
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
	return JSON.stringify({ position, quaternion, aspect, fov });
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
	const payload = cameraPayload(camera);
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

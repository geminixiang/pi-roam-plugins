import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Camera } from "./contract.ts";

type Preset = "home" | "top" | "front" | "focus" | "camera";

function loadPreview(bytes: ArrayBuffer) {
	const manager = new T.LoadingManager();
	manager.setURLModifier((url) => {
		if (url.startsWith("blob:") || url.startsWith("data:")) return url;
		throw new Error("Preview assets must be embedded.");
	});
	const loader = new GLTFLoader(manager);
	loader.register((parser) => {
		const document: Record<string, { uri?: string }[]> = parser.json;
		for (const item of [...(document.buffers ?? []), ...(document.images ?? [])]) {
			if (item.uri !== undefined && !item.uri.startsWith("data:"))
				throw new Error("Preview assets must be embedded.");
		}
		return { name: "RoamEmbeddedAssets" };
	});
	return loader.parseAsync(bytes, "");
}

function release(roots: T.Object3D[]) {
	const materials = new Set<T.Material>();
	const textures = new Set<T.Texture>();
	for (const root of roots)
		root.traverse((node) => {
			if (node instanceof T.Mesh || node instanceof T.Line || node instanceof T.Points) {
				node.geometry.dispose();
				for (const material of [node.material].flat()) materials.add(material);
			}
			if (node instanceof T.SkinnedMesh) node.skeleton.dispose();
			if (node instanceof T.InstancedMesh) node.dispose();
			if (node instanceof T.DirectionalLight) node.dispose();
		});
	for (const material of materials) {
		for (const value of Object.values(material)) if (value instanceof T.Texture) textures.add(value);
		material.dispose();
	}
	for (const texture of textures) {
		texture.dispose();
		if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap) texture.image.close();
	}
}

function studio(scene: T.Scene, box: T.Box3, size: number) {
	const center = box.getCenter(new T.Vector3());
	scene.background = new T.Color(0xebeae6);
	const key = new T.DirectionalLight(0xfff4e2, 2.35);
	key.position.copy(center).addScaledVector(new T.Vector3(0.65, 1.25, 0.48), size);
	key.target.position.copy(center);
	key.castShadow = true;
	key.shadow.mapSize.set(2048, 2048);
	const r = size * 0.62;
	Object.assign(key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.1 * size, far: 3 * size });
	key.shadow.camera.updateProjectionMatrix();
	key.shadow.bias = -0.0002;
	key.shadow.normalBias = size * 0.0005;
	key.shadow.radius = 3;
	const fill = new T.DirectionalLight(0xdfeaff, 0.82);
	fill.position.set(-1, 0.5, -1);
	scene.add(key, key.target, fill, new T.HemisphereLight(0xfffdf9, 0xdad5cc, 1.8));
	const floor = new T.Mesh(
		new T.PlaneGeometry(4 * size, 4 * size),
		new T.ShadowMaterial({ opacity: 0.16, color: 0x31291e }),
	);
	floor.rotation.x = -Math.PI / 2;
	floor.position.set(center.x, box.min.y - size * 0.0002, center.z);
	floor.receiveShadow = true;
	const step = 10 ** Math.round(Math.log10(size / 16));
	const grid = new T.GridHelper(step * 80, 80, 0x7a7266, 0x99958b);
	grid.position.copy(floor.position);
	grid.position.x = Math.round(center.x / step) * step;
	grid.position.z = Math.round(center.z / step) * step;
	grid.material.transparent = true;
	grid.material.opacity = 0.16;
	grid.material.depthWrite = false;
	scene.add(floor, grid);
}

function nameFor(object: T.Object3D) {
	for (let node: T.Object3D | null = object; node; node = node.parent) {
		const name: unknown = node.userData.roamName;
		if (typeof name === "string" && name) return name;
	}
	return object.name || `${object.type} ${object.id}`;
}

function highlight(material: T.Material) {
	const copy = material.clone();
	if (copy instanceof T.MeshStandardMaterial) {
		copy.emissive.setHex(0xff810a);
		copy.emissiveIntensity = 0.65;
	} else if (copy instanceof T.MeshBasicMaterial) copy.color.setHex(0xffa431);
	return copy;
}

function frame(camera: T.PerspectiveCamera, controls: OrbitControls, box: T.Box3, direction: T.Vector3, size: number) {
	controls.target.copy(box.getCenter(new T.Vector3()));
	camera.position.copy(controls.target).add(direction.normalize());
	camera.lookAt(controls.target);
	const half = box.getSize(new T.Vector3()).multiplyScalar(0.5);
	const inverse = camera.quaternion.clone().invert();
	const slope = Math.tan(T.MathUtils.degToRad(camera.fov / 2));
	let distance = size * 0.001;
	for (const x of [-half.x, half.x])
		for (const y of [-half.y, half.y])
			for (const z of [-half.z, half.z]) {
				const p = new T.Vector3(x, y, z).applyQuaternion(inverse);
				distance = Math.max(
					distance,
					p.z + (1.16 * Math.max(Math.abs(p.x) / camera.aspect, Math.abs(p.y))) / slope,
				);
			}
	camera.position.copy(controls.target).addScaledVector(direction, distance);
	controls.update();
}

export async function viewport(
	canvas: HTMLCanvasElement,
	bytes: ArrayBuffer,
	select: (name: string) => void,
	signal: AbortSignal,
) {
	signal.throwIfAborted();
	const gltf = await loadPreview(bytes);
	const scene = new T.Scene();
	scene.add(gltf.scene);
	const resources: Array<() => void> = [() => release([scene, ...gltf.scenes.filter((root) => root !== gltf.scene)])];
	let disposed = false;
	function dispose() {
		if (disposed) return;
		disposed = true;
		signal.removeEventListener("abort", dispose);
		for (const cleanup of resources.toReversed()) cleanup();
	}
	try {
		signal.throwIfAborted();
		scene.updateMatrixWorld(true);
		const meshes = new Map<T.Mesh, { name: string; box: T.Box3; material: T.Material | T.Material[] }>();
		const bounds = new T.Box3();
		const cameras: (T.PerspectiveCamera | T.OrthographicCamera)[] = [];
		gltf.scene.traverse((node) => {
			if (node instanceof T.Light) node.visible = false;
			if (node instanceof T.PerspectiveCamera || node instanceof T.OrthographicCamera) cameras.push(node);
			if (!(node instanceof T.Mesh)) return;
			node.castShadow = true;
			node.receiveShadow = true;
			const source = node instanceof T.InstancedMesh || node instanceof T.SkinnedMesh ? node : node.geometry;
			if (!source.boundingBox) source.computeBoundingBox();
			if (!source.boundingBox || source.boundingBox.isEmpty()) return;
			const box = source.boundingBox.clone().applyMatrix4(node.matrixWorld);
			meshes.set(node, { name: nameFor(node), box, material: node.material });
			bounds.union(box);
		});
		const center = bounds.getCenter(new T.Vector3());
		const size = bounds.getSize(new T.Vector3()).length();
		if (!Number.isFinite(size) || size <= 0) throw new Error("No visible geometry in the preview.");
		studio(scene, bounds, size);
		const renderer = new T.WebGLRenderer({ canvas, antialias: true });
		resources.unshift(() => renderer.dispose());
		renderer.toneMapping = T.NeutralToneMapping;
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = T.PCFShadowMap;
		renderer.shadowMap.autoUpdate = false;
		renderer.shadowMap.needsUpdate = true;
		const camera = new T.PerspectiveCamera(36, 1, size * 0.0001, size * 100);
		const controls = new OrbitControls(camera, canvas);
		resources.push(() => controls.dispose());
		controls.minDistance = size * 0.0005;
		controls.maxDistance = size * 50;
		let pending = 0;
		function draw() {
			if (disposed || pending) return;
			pending = requestAnimationFrame(() => {
				pending = 0;
				camera.near = Math.max(
					size * 0.0001,
					center.clone().sub(camera.position).dot(camera.getWorldDirection(new T.Vector3())) - size,
				);
				camera.far = Math.max(camera.near + size * 10, size * 100);
				camera.updateProjectionMatrix();
				renderer.render(scene, camera);
			});
		}
		controls.addEventListener("change", draw);
		resources.push(() => cancelAnimationFrame(pending));
		const highlights = new Map<T.Material, T.Material>();
		function tint(material: T.Material) {
			const existing = highlights.get(material);
			if (existing) return existing;
			const copy = highlight(material);
			highlights.set(material, copy);
			return copy;
		}
		let selected = "";
		function mark(name: string) {
			selected = name;
			for (const [mesh, part] of meshes) {
				const material = part.material;
				mesh.material =
					part.name !== name ? material : Array.isArray(material) ? material.map(tint) : tint(material);
			}
			draw();
		}
		resources.push(() => {
			mark("");
			for (const material of highlights.values()) material.dispose();
		});
		let preset: Preset | undefined = "home";
		controls.addEventListener("start", () => {
			preset = undefined;
		});
		const source = cameras.find((item) => nameFor(item) === gltf.scene.userData.roamCamera) ?? cameras[0];
		function view(mode: Preset) {
			if (disposed) return;
			const box = new T.Box3();
			for (const [mesh, part] of meshes)
				if (mesh.layers.isEnabled(0) && (mode !== "focus" || !selected || part.name === selected))
					box.union(part.box);
			if (box.isEmpty()) box.copy(bounds);
			preset = mode;
			if (mode === "camera" && source) {
				camera.fov = source instanceof T.PerspectiveCamera ? source.fov : 3;
				source.getWorldPosition(camera.position);
				source.getWorldQuaternion(camera.quaternion);
				const forward = camera.getWorldDirection(new T.Vector3());
				const depth = box.getCenter(new T.Vector3()).sub(camera.position).dot(forward);
				controls.target.copy(camera.position).addScaledVector(forward, depth > 0 ? depth : size);
				if (source instanceof T.OrthographicCamera) {
					const distance = (source.top - source.bottom) / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)));
					camera.position.copy(controls.target).addScaledVector(forward, -distance);
				}
			} else {
				camera.fov = 36;
				const direction =
					mode === "focus"
						? camera.getWorldDirection(new T.Vector3()).negate()
						: mode === "top"
							? new T.Vector3(0, 1, 0.0001)
							: mode === "front"
								? new T.Vector3(0, 0, 1)
								: new T.Vector3(0.85, 0.72, 1.2);
				frame(camera, controls, box, direction, size);
			}
			controls.maxDistance = Math.max(size * 50, camera.position.distanceTo(controls.target) * 2);
			camera.updateProjectionMatrix();
			draw();
		}
		function resize() {
			if (disposed) return;
			const width = Math.max(1, canvas.clientWidth),
				height = Math.max(1, canvas.clientHeight);
			renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
			renderer.setSize(width, height, false);
			camera.aspect = width / height;
			camera.updateProjectionMatrix();
			if (preset) view(preset);
			else draw();
		}
		const observer = new ResizeObserver(resize);
		observer.observe(canvas);
		resources.push(() => observer.disconnect());
		resize();
		const events = new AbortController();
		resources.push(() => events.abort());
		const options = { signal: events.signal };
		let down: PointerEvent | undefined;
		canvas.addEventListener(
			"pointerdown",
			(event) => {
				down = event.isPrimary && event.button === 0 ? event : undefined;
			},
			options,
		);
		canvas.addEventListener(
			"pointerup",
			(event) => {
				const start = down;
				down = undefined;
				if (
					!start ||
					start.pointerId !== event.pointerId ||
					Math.hypot(start.clientX - event.clientX, start.clientY - event.clientY) > 4
				)
					return;
				const rect = canvas.getBoundingClientRect();
				const point = new T.Vector2(
					(2 * (event.clientX - rect.left)) / rect.width - 1,
					1 - (2 * (event.clientY - rect.top)) / rect.height,
				);
				const ray = new T.Raycaster();
				camera.updateMatrixWorld();
				ray.setFromCamera(point, camera);
				const hit = ray.intersectObjects<T.Mesh>([...meshes.keys()], false)[0];
				mark(hit ? (meshes.get(hit.object)?.name ?? "") : "");
				select(selected);
			},
			options,
		);
		canvas.addEventListener(
			"dblclick",
			() => {
				if (selected) view("focus");
			},
			options,
		);
		canvas.addEventListener(
			"webglcontextrestored",
			() => {
				renderer.shadowMap.needsUpdate = true;
				draw();
			},
			options,
		);
		signal.addEventListener("abort", dispose, { once: true });
		return {
			dispose,
			view,
			hasCamera: !!source,
			count: new Set([...meshes.values()].map((part) => part.name)).size,
			camera(): Camera {
				return {
					position: camera.position.toArray(),
					quaternion: camera.quaternion.toArray(),
					fov: camera.fov,
					aspect: camera.aspect,
				};
			},
			hide() {
				if (!selected || disposed) return;
				for (const [mesh, part] of meshes) if (part.name === selected) mesh.layers.disable(0);
				renderer.shadowMap.needsUpdate = true;
				mark("");
				select("");
			},
			showAll() {
				for (const mesh of meshes.keys()) mesh.layers.enable(0);
				renderer.shadowMap.needsUpdate = true;
				draw();
			},
		};
	} catch (error) {
		dispose();
		throw error;
	}
}

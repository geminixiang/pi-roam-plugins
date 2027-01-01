import { glazing } from "./glazing.ts";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Camera } from "./contract.ts";

import { movement, startingPose, turn, type Mode, type Pose } from "./walk.ts";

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
	return grid;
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
	onMode?: (mode: Mode) => void,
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
		const extras = gltf.scene.userData;
		const scenes: string[] = Array.isArray(extras.roamScenes)
			? extras.roamScenes.filter((item: unknown) => typeof item === "string")
			: [];
		const sceneName: string = typeof extras.roamScene === "string" ? extras.roamScene : "";
		const unit: number = Number.isFinite(extras.roamUnit) && extras.roamUnit > 0 ? extras.roamUnit : 1;
		const ceilings = new Set<T.Object3D>();
		const hidden = new Set<T.Mesh>();
		const meshes = new Map<T.Mesh, { name: string; box: T.Box3; material: T.Material | T.Material[] }>();
		const bounds = new T.Box3();
		const cameras: (T.PerspectiveCamera | T.OrthographicCamera)[] = [];
		gltf.scene.traverse((node) => {
			if (node instanceof T.Light) node.visible = false;
			if (node instanceof T.PerspectiveCamera || node instanceof T.OrthographicCamera) cameras.push(node);
			if (node.userData.roamCeiling === true || (node.parent && ceilings.has(node.parent))) {
				ceilings.add(node);
				node.layers.disable(0);
			}
			if (!(node instanceof T.Mesh)) return;
			for (const material of [node.material].flat()) material.side = T.DoubleSide;
			node.castShadow = true;
			const restoreGlass = glazing(node);
			if (restoreGlass) resources.push(restoreGlass);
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
		const floor: number = Number.isFinite(extras.roamFloor) ? extras.roamFloor : bounds.min.y;
		const grid = studio(scene, bounds, size);
		const interior = new T.HemisphereLight(0xfffaf1, 0xfff1df, 1.45);
		interior.visible = false;
		scene.add(interior);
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
		const events = new AbortController();
		resources.push(() => events.abort());
		const options = { signal: events.signal };
		let mode: Mode = "orbit";
		let height = 1.6;
		let initial: Pose | undefined;
		let pose: Pose | undefined;
		let pending = 0;
		const input = movement(canvas, events.signal, () => !disposed && mode === "walk", draw);
		function sync() {
			if (!pose || mode !== "walk") return;
			camera.position.copy(pose.position);
			camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
			camera.fov = Math.min(98, Math.max(67, T.MathUtils.radToDeg(2 * Math.atan(0.68 / camera.aspect))));
			camera.updateProjectionMatrix();
		}
		function draw() {
			if (disposed || pending) return;
			pending = requestAnimationFrame((time) => {
				pending = 0;
				if (mode === "walk" && pose) {
					input.advance(pose, unit, time);
					sync();
				}
				camera.near =
					mode === "walk"
						? 0.015 / unit
						: Math.max(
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
		let ceilingVisible = false;
		function visibility() {
			for (const mesh of meshes.keys()) mesh.layers.enable(0);
			for (const node of ceilings) {
				if (ceilingVisible && mode !== "place") node.layers.enable(0);
				else node.layers.disable(0);
			}
			for (const mesh of hidden) mesh.layers.disable(0);
			if (selected && ![...meshes].some(([mesh, part]) => mesh.layers.isEnabled(0) && part.name === selected)) {
				mark("");
				select("");
			}
			renderer.shadowMap.needsUpdate = true;
			draw();
		}
		let down: PointerEvent | undefined;
		function switchMode(next: Mode) {
			if (next === mode) return;
			down = undefined;
			input.stop();
			mode = next;
			controls.enabled = mode === "orbit";
			interior.visible = mode === "walk";
			grid.visible = mode !== "walk";
			visibility();
			onMode?.(next);
		}
		function spawnPose() {
			if (!initial) {
				const boxes: T.Box3[] = [];
				const floors: T.Mesh[] = [];
				const plan = new T.Box3();
				for (const [mesh, { box }] of meshes) {
					if (ceilings.has(mesh)) continue;
					boxes.push(box);
					plan.union(box);
					if (box.min.y <= floor + 0.12 / unit && box.max.y >= floor - 0.12 / unit) floors.push(mesh);
				}
				const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0), 0, 0.25 / unit);
				initial = startingPose(plan.isEmpty() ? bounds : plan, boxes, floor, unit, height, (point) => {
					ray.ray.origin.copy(point).y = floor + 0.125 / unit;
					return floors.some((mesh) => ray.intersectObject(mesh, false).length > 0);
				});
			}
			return { ...initial, position: initial.position.clone() };
		}
		function walk(eyeHeight: number) {
			if (disposed) return;
			if (Number.isFinite(eyeHeight) && eyeHeight > 0) height = eyeHeight;
			pose ??= spawnPose();
			pose.position.y = floor + height / unit;
			preset = undefined;
			switchMode("walk");
			sync();
			canvas.focus({ preventScroll: true });
			draw();
		}
		function look(action: "up" | "level" | "reset") {
			if (disposed) return;
			if (action === "reset") pose = spawnPose();
			else {
				pose ??= spawnPose();
				pose.pitch = action === "up" ? Math.PI / 2 : 0;
			}
			walk(height);
		}
		function place() {
			if (disposed) return;
			switchMode("place");
			compose("top");
		}
		function view(angle: Preset) {
			if (disposed) return;
			switchMode("orbit");
			compose(angle);
		}
		function compose(angle: Preset) {
			if (disposed) return;
			const box = new T.Box3();
			for (const [mesh, part] of meshes)
				if (mesh.layers.isEnabled(0) && (angle !== "focus" || !selected || part.name === selected))
					box.union(part.box);
			if (box.isEmpty()) box.copy(bounds);
			preset = angle;
			if (angle === "camera" && source) {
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
					angle === "focus"
						? camera.getWorldDirection(new T.Vector3()).negate()
						: angle === "top"
							? new T.Vector3(0, 1, 0.0001)
							: angle === "front"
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
				pixelHeight = Math.max(1, canvas.clientHeight);
			renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
			renderer.setSize(width, pixelHeight, false);
			camera.aspect = width / pixelHeight;
			camera.updateProjectionMatrix();
			if (preset) compose(preset);
			else {
				sync();
				draw();
			}
		}
		const observer = new ResizeObserver(resize);
		observer.observe(canvas);
		resources.push(() => observer.disconnect());
		resize();
		let dragged = false;
		let lastX = 0,
			lastY = 0;
		canvas.addEventListener(
			"pointercancel",
			(event) => {
				if (down?.pointerId === event.pointerId) down = undefined;
			},
			options,
		);
		canvas.addEventListener(
			"pointermove",
			(event) => {
				if (mode !== "walk" || !pose || !down || event.pointerId !== down.pointerId) return;
				if (!dragged && Math.hypot(event.clientX - lastX, event.clientY - lastY) < 3) return;
				dragged = true;
				const scale = Math.PI / Math.max(300, Math.min(canvas.clientWidth, canvas.clientHeight));
				turn(pose, (event.clientX - lastX) * scale, (event.clientY - lastY) * scale);
				lastX = event.clientX;
				lastY = event.clientY;
				sync();
				draw();
			},
			options,
		);
		canvas.addEventListener(
			"pointerdown",
			(event) => {
				if (mode === "walk" && down) return;
				down = (event.isPrimary || mode === "walk") && event.button === 0 ? event : undefined;
				dragged = false;
				if (down && mode !== "orbit") {
					canvas.focus({ preventScroll: true });
					canvas.setPointerCapture(event.pointerId);
					lastX = event.clientX;
					lastY = event.clientY;
				}
			},
			options,
		);
		canvas.addEventListener(
			"pointerup",
			(event) => {
				const start = down;
				if (!start || start.pointerId !== event.pointerId) return;
				down = undefined;
				if (dragged || Math.hypot(start.clientX - event.clientX, start.clientY - event.clientY) > 4) return;
				const rect = canvas.getBoundingClientRect();
				const point = new T.Vector2(
					(2 * (event.clientX - rect.left)) / rect.width - 1,
					1 - (2 * (event.clientY - rect.top)) / rect.height,
				);
				const ray = new T.Raycaster();
				camera.updateMatrixWorld();
				ray.setFromCamera(point, camera);
				if (mode === "place") {
					const position = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -floor), new T.Vector3());
					if (position) {
						pose ??= spawnPose();
						pose.position.copy(position);
						pose.pitch = 0;
						walk(height);
					}
					return;
				}
				const hit = ray.intersectObjects<T.Mesh>([...meshes.keys()], false)[0];
				mark(hit ? (meshes.get(hit.object)?.name ?? "") : "");
				select(selected);
			},
			options,
		);
		canvas.addEventListener(
			"dblclick",
			() => {
				if (mode === "orbit" && selected) view("focus");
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
			scenes,
			sceneName,
			hasCeiling: ceilings.size > 0,
			walk,
			place,
			look,
			move: input.move,
			ceiling(visible: boolean) {
				if (disposed) return;
				ceilingVisible = visible;
				visibility();
			},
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
				for (const [mesh, part] of meshes) if (part.name === selected) hidden.add(mesh);
				visibility();
			},
			showAll() {
				if (disposed) return;
				hidden.clear();
				visibility();
			},
		};
	} catch (error) {
		dispose();
		throw error;
	}
}

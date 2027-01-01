import { Color, DoubleSide, MeshStandardMaterial, type Mesh, type Object3D } from "three";
const glass = {
	clear: { color: 0xbbe3f2, opacity: 0.14, roughness: 0.12 },
	semi: { color: 0xc7e2ea, opacity: 0.29, roughness: 0.35 },
	frost: { color: 0xe3eef2, opacity: 0.65, roughness: 0.92 },
	pattern: { color: 0xc4dfe4, opacity: 0.45, roughness: 0.52 },
	tint: { color: 0x57757c, opacity: 0.32, roughness: 0.24 },
};
export function glazing(mesh: Mesh) {
	let owner: Object3D = mesh;
	while (!owner.userData.roamName && owner.parent) owner = owner.parent;
	const kind: unknown = owner.userData.roamGlazing;
	if (kind !== "clear" && kind !== "semi" && kind !== "tint" && kind !== "frost" && kind !== "pattern") return;
	const preset = glass[kind];
	const alpha: unknown = owner.userData.roamAlpha;
	const opacity =
		typeof alpha === "number" && Number.isFinite(alpha) && alpha >= 0 && alpha <= 1 ? alpha : preset.opacity;
	const make = () =>
		new MeshStandardMaterial({
			color: new Color(preset.color),
			roughness: preset.roughness,
			opacity,
			transparent: true,
			depthWrite: false,
			side: DoubleSide,
			forceSinglePass: true,
		});
	const original = mesh.material;
	mesh.castShadow = false;
	mesh.material = Array.isArray(original) ? original.map(make) : make();
	return () => {
		for (const m of [mesh.material].flat()) m.dispose();
		mesh.material = original;
	};
}

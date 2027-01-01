import { Color, DoubleSide, MeshStandardMaterial, type Material, type Mesh, type Object3D } from "three";
const glass = {
	clear: { color: 0xbbe3f2, opacity: 0.14, roughness: 0.12 },
	semi: { color: 0xc7e2ea, opacity: 0.29, roughness: 0.35 },
	frost: { color: 0xe3eef2, opacity: 0.65, roughness: 0.92 },
	pattern: { color: 0xc4dfe4, opacity: 0.45, roughness: 0.52 },
	tint: { color: 0x57757c, opacity: 0.32, roughness: 0.24 },
};
function presetOf(value: unknown) {
	if (value === "clear" || value === "semi" || value === "tint" || value === "frost" || value === "pattern")
		return glass[value];
	return undefined;
}
function opacityOf(value: unknown) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined;
}
export function glazing(mesh: Mesh) {
	let owner: Object3D = mesh;
	while (!owner.userData.roamName && owner.parent) owner = owner.parent;
	const original = mesh.material;
	const shadows = mesh.castShadow;
	const made: Material[] = [];
	function make(material: Material) {
		const preset = presetOf(material.userData.roamGlazing) ?? presetOf(owner.userData.roamGlazing);
		if (!preset) return material;
		const opacity = opacityOf(material.userData.roamAlpha) ?? opacityOf(owner.userData.roamAlpha) ?? preset.opacity;
		const pane = new MeshStandardMaterial({
			color: new Color(preset.color),
			roughness: preset.roughness,
			opacity,
			transparent: true,
			depthWrite: false,
			side: DoubleSide,
			forceSinglePass: true,
		});
		made.push(pane);
		return pane;
	}
	const next = Array.isArray(original) ? original.map(make) : make(original);
	if (!made.length) return;
	if (!Array.isArray(original) || made.length === original.length) mesh.castShadow = false;
	mesh.material = next;
	return () => {
		for (const material of made) material.dispose();
		mesh.material = original;
		mesh.castShadow = shadows;
	};
}

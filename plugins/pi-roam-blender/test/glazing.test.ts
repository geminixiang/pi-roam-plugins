import { test } from "node:test";
import assert from "node:assert/strict";
import { Mesh, MeshPhysicalMaterial, Group, DoubleSide } from "three";
import { glazing } from "../glazing.ts";

test("preview panes do not mutate shared materials, child frames or render data", () => {
	const original = new MeshPhysicalMaterial({ transmission: 1 });
	const pane = new Mesh(undefined, original);
	const frame = new Mesh(undefined, original);
	pane.add(frame);
	pane.userData = { roamName: "Pane", roamGlazing: "clear", roamAlpha: 0.17 };
	frame.userData = { roamName: "Frame" };
	assert.equal(glazing(frame), undefined);
	const restore = glazing(pane);
	assert.ok(restore);
	assert.notEqual(pane.material, original);
	assert.equal(frame.material, original);
	assert.equal(original.opacity, 1);
	assert.equal(pane.material.opacity, 0.17);
	assert.equal(pane.material.transparent, true);
	assert.equal(pane.material.depthWrite, false);
	assert.equal(pane.material.side, DoubleSide);
	assert.equal(pane.castShadow, false);
	restore();
	assert.equal(pane.material, original);
});
test("multi-primitive glass respects presets and rejects malformed values", () => {
	for (const [kind, alpha] of Object.entries({ clear: 0.14, semi: 0.29, frost: 0.65, pattern: 0.45, tint: 0.32 })) {
		const group = new Group();
		const mesh = new Mesh();
		group.add(mesh);
		group.userData = { roamName: "Pane", roamGlazing: kind, roamAlpha: NaN };
		const restore = glazing(mesh);
		assert.ok(restore);
		assert.ok(!Array.isArray(mesh.material));
		assert.equal(mesh.material.opacity, alpha);
		restore();
	}
	const other = new Mesh();
	other.userData = { roamName: "Other", roamGlazing: "glass", roamAlpha: 0.5 };
	assert.equal(glazing(other), undefined);
});

test("semi glass preserves explicit opacity including both endpoints", () => {
	for (const value of [0, 0.14, 0.29, 0.48, 0.65, 1]) {
		const mesh = new Mesh();
		mesh.userData = { roamName: "Pane", roamGlazing: "semi", roamAlpha: value };
		const restore = glazing(mesh);
		assert.ok(restore);
		assert.ok(!Array.isArray(mesh.material));
		assert.equal(mesh.material.opacity, value);
		restore();
	}
});

test("shared material properties override only the fields they specify", () => {
	const shared = new MeshPhysicalMaterial();
	shared.userData = { roamGlazing: "frost" };
	for (const alpha of [0.29, 0.41]) {
		const pane = new Mesh(undefined, shared);
		pane.userData = { roamName: "Pane", roamGlazing: "semi", roamAlpha: alpha };
		const restore = glazing(pane);
		assert.ok(restore);
		assert.equal(pane.material.opacity, alpha);
		assert.equal(pane.material.roughness, 0.92);
		restore();
		assert.equal(pane.material, shared);
	}
	shared.userData = { roamAlpha: 0.52 };
	const solid = new MeshPhysicalMaterial();
	const pane = new Mesh(undefined, [shared, solid]);
	pane.userData = { roamName: "Glass", roamGlazing: "semi", roamAlpha: 0.29 };
	const reset = glazing(pane);
	assert.ok(reset);
	assert.deepEqual(
		pane.material.map((m) => m.opacity),
		[0.52, 0.29],
	);
	reset();
	assert.deepEqual(pane.material, [shared, solid]);
	assert.equal(glazing(new Mesh(undefined, shared)), undefined);
});

test("a material-only glass slot leaves unmarked solid slots and their shadows untouched", () => {
	const solid = new MeshPhysicalMaterial(),
		translucent = new MeshPhysicalMaterial();
	translucent.userData = { roamGlazing: "clear", roamAlpha: 0.2 };
	const frame = new Mesh(undefined, [solid, translucent]);
	frame.castShadow = true;
	const reset = glazing(frame);
	assert.ok(reset);
	assert.equal(frame.material[0], solid);
	assert.equal(frame.material[1].opacity, 0.2);
	assert.equal(frame.castShadow, true);
	reset();
	assert.equal(frame.material[1], translucent);
});

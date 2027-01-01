import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, Vector3 } from "three";
import { startingPose, step, turn } from "../walk.ts";

test("spawn avoids an obstruction at the center and requires floor support", () => {
	const bounds = new Box3(new Vector3(-400, 25, -400), new Vector3(400, 320, 400));
	const wall = new Box3(new Vector3(-10, 25, -400), new Vector3(10, 320, 400));
	const pose = startingPose(bounds, [wall], 25, 0.01, 1.75, (p) => p.x > 0);
	assert.equal(pose.position.y, 200);
	assert.ok(pose.position.x > 150);
	assert.ok(Math.cos(pose.yaw) ** 2 > 0.9);
});

test("an empty floor plan still produces a level eye pose", () => {
	const box = new Box3(new Vector3(-4, 0, -5), new Vector3(4, 3, 5));
	const pose = startingPose(box, [], 0, 1, 1.7, () => false);
	assert.deepEqual(pose.position.toArray(), [0, 1.7, 0]);
	assert.equal(pose.pitch, 0);
});

test("looking straight up or down keeps movement horizontal and relative to yaw", () => {
	const pose = { position: new Vector3(0, 2, 0), yaw: 0, pitch: 0 };
	turn(pose, Math.PI / 2, -Math.PI);
	assert.equal(pose.pitch, Math.PI / 2);
	step(pose, new Set(["forward"]), 2);
	assert.ok(pose.position.distanceTo(new Vector3(2, 2, 0)) < 1e-8);
	turn(pose, 0, 2 * Math.PI);
	assert.equal(pose.pitch, -Math.PI / 2);
	step(pose, new Set(["right"]), 1);
	assert.ok(pose.position.distanceTo(new Vector3(2, 2, 1)) < 1e-8);
});

test("diagonal speed is normalized and opposite inputs cancel", () => {
	const pose = { position: new Vector3(), yaw: 1, pitch: 0 };
	step(pose, new Set(["back", "left"]), 3);
	assert.ok(Math.abs(pose.position.length() - 3) < 1e-8);
	const before = pose.position.clone();
	step(pose, new Set(["back", "forward"]), 1);
	assert.deepEqual(pose.position, before);
});

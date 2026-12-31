import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, realpath, rm, writeFile, symlink, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { project, scenes, resolveScene, validCamera } from "../files.ts";

test("only configured sessions can find real, unchanged scene files", async (t) => {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "studio-list-")));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const cfg = join(dir, "blender.json");
	assert.equal(await project(dir, "a"), null);
	await writeFile(cfg, JSON.stringify({ binary: process.execPath, sessions: { a: dir } }), { mode: 0o600 });
	assert.equal(await project(dir, "b"), null);
	assert.equal((await project(dir, "a"))?.folder, dir);
	const name = "Scene 3.blend",
		path = join(dir, name);
	await writeFile(path, "preview");
	await writeFile(path + "1", "backup");
	await symlink(path, join(dir, "link.blend"));
	const files = await scenes(dir);
	assert.equal(files.length, 1);
	assert.equal(await resolveScene(dir, files[0]), path);
	await assert.rejects(resolveScene(dir, { ...files[0], name: "../" + name }));
	await writeFile(path, "changed data");
	await assert.rejects(resolveScene(dir, files[0]));
	await chmod(cfg, 0o644);
	await assert.rejects(project(dir, "a"));
});
test("rejects non-finite coordinates or a camera with no orientation", () => {
	const c = { position: [0, 1, 2], quaternion: [0, 0, 0, 1], fov: 36, aspect: 1 };
	assert.ok(validCamera(c));
	assert.ok(!validCamera({ ...c, position: [1, NaN, 2] }));
	assert.ok(!validCamera({ ...c, quaternion: [0, 0, 0, 0] }));
});

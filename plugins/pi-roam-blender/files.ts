import { constants } from "node:fs";
import { open, readdir, realpath, stat, access } from "node:fs/promises";
import { join, isAbsolute, basename, dirname } from "node:path";
import type { Scene, Camera } from "./contract.ts";
export async function project(dataDir: string, session: string) {
	const file = await open(join(dataDir, "blender.json"), constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => null);
	if (!file) return null;
	try {
		const meta = await file.stat();
		if (!meta.isFile() || meta.uid !== process.getuid?.() || meta.mode & 0o077)
			throw Error("Invalid configuration permissions");
		const config = JSON.parse(await file.readFile("utf8"));
		const folder = config.sessions?.[session];
		if (!folder) return null;
		if (!isAbsolute(folder) || !isAbsolute(config.binary)) throw Error("Expected absolute paths");
		await access(config.binary, constants.X_OK);
		return { folder: await realpath(folder), binary: String(config.binary) };
	} finally {
		await file.close();
	}
}
export async function scenes(folder: string): Promise<Scene[]> {
	const names = (await readdir(folder, { withFileTypes: true })).filter(
		(d) => d.isFile() && !d.name.startsWith(".") && /\.blend$/i.test(d.name),
	);
	const rows = await Promise.all(
		names.map(async (d) => {
			const m = await stat(join(folder, d.name), { bigint: true });
			return { name: d.name, revision: `${m.mtimeNs}:${m.size}:${m.ino}`, time: m.mtimeNs };
		}),
	);
	return rows
		.toSorted((a, b) =>
			a.time > b.time ? -1 : a.time < b.time ? 1 : b.name.localeCompare(a.name, undefined, { numeric: true }),
		)
		.map(({ name, revision }) => ({ name, revision }));
}
export async function exactScene(folder: string, path: string) {
	if (!isAbsolute(path) || (await realpath(dirname(path))) !== folder) return undefined;
	const file = (await scenes(folder)).find((f) => f.name === basename(path));
	if (!file || (await realpath(path)) !== join(folder, file.name)) return undefined;
	return file;
}
export async function resolveScene(folder: string, scene: Scene) {
	const match = (await scenes(folder)).find((r) => r.name === scene.name && r.revision === scene.revision);
	if (!match) throw Error("場景已變更，請重新整理");
	const source = join(folder, match.name);
	if ((await realpath(source)) !== source) throw Error("場景路徑無效");
	return source;
}
export function validCamera(c: Camera) {
	return (
		c.position.length === 3 &&
		c.quaternion.length === 4 &&
		c.position.every((n) => Number.isFinite(n) && Math.abs(n) < 1e7) &&
		Math.abs(Math.hypot(...c.quaternion) - 1) < 0.001 &&
		c.fov > 0 &&
		c.fov < 179 &&
		c.aspect >= 0.1 &&
		c.aspect <= 10
	);
}

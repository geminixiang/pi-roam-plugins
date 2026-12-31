import { allow, constant, defineFacet, deny, forbidden } from "@earendil-works/pi-roam/v1";
import { admitOwner, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Studio, Selection, chunk, type Scene } from "./contract.ts";
import { project, resolveScene, scenes, validCamera } from "./files.ts";
import { runBlender } from "./engine.ts";

const fail = (error: string) => ({ id: "", size: 0, error });
export default defineFacet((host) => {
	const shares = new Map<string, { source: string; scene: Scene; value: string }>();
	const running = new Map<string, AbortController>();
	const output = new Map<string, { id: string; scene: Scene; source: string; data: Buffer }>();
	host.serve(
		Studio,
		({ session }, _principal, _grant, self) => {
			const runtime = self.registry(ServerRuntime);
			const progress = self.writable(-1);
			const settings = () => project(runtime.value.dataDir, session);
			const sourceOf = async (scene: Scene) => {
				const p = await settings();
				if (!p) throw forbidden("未連接此對話的場景資料夾");
				return { source: await resolveScene(p.folder, scene), binary: p.binary };
			};
			return {
				progress: self.derive([progress], ([p]) => p),
				list: async () => {
					try {
						const p = await settings();
						if (!p) return { files: [], error: "這個對話尚未連接 Blender 資料夾。" };
						return { files: await scenes(p.folder), error: "" };
					} catch {
						return { files: [], error: "無法開啟資料夾，請檢查 Blender 路徑與設定檔權限。" };
					}
				},
				build: async ({ scene, camera, kind }, ctx) => {
					if (running.has(session)) return fail("這個對話已有工作執行中。");
					if (camera && !validCamera(camera)) return fail("視角參數無效。");
					const controller = new AbortController();
					running.set(session, controller);
					progress.set(0);
					const signal = AbortSignal.any([
						controller.signal,
						AbortSignal.timeout(300000),
						...(ctx.abortSignal ? [ctx.abortSignal] : []),
					]);
					let dir = "";
					try {
						const { source, binary } = await sourceOf(scene);
						dir = await mkdtemp(join(tmpdir(), "roam-blender-"));
						const path = join(dir, kind === "preview" ? "scene.glb" : "still.png");
						await runBlender({
							binary,
							source,
							output: path,
							camera,
							signal,
							progress: (n) => {
								if (!signal.aborted) progress.set(Math.floor(Math.min(99, Math.max(0, n))));
							},
						});
						signal.throwIfAborted();
						if ((await sourceOf(scene)).source !== source) return fail("來源已變更，請重新整理。");
						const { size } = await stat(path);
						if (!size || size > 128 * 1024 * 1024) return fail("輸出為空或超過 128 MiB，請簡化場景。");
						const id = randomUUID();
						const slot = session + kind;
						output.set(slot, { id, scene, source, data: await readFile(path) });
						setTimeout(() => {
							if (output.get(slot)?.id === id) output.delete(slot);
						}, 300000).unref();
						return { id, size, error: "" };
					} catch (e) {
						if (e instanceof Error && e.message.startsWith("No active scene camera"))
							return fail("場景沒有啟用的相機，請改用「渲染目前視角」。");
						return fail(
							controller.signal.aborted
								? "已取消"
								: signal.aborted
									? "工作已中斷或超過五分鐘。"
									: e instanceof Error && e.message.startsWith("場景已")
										? e.message
										: "Blender 執行失敗，請檢查場景、相機及本機 Blender。",
						);
					} finally {
						running.delete(session);
						progress.set(-1);
						if (dir) await rm(dir, { recursive: true, force: true });
					}
				},
				cancel: async () => {
					running.get(session)?.abort();
					return null;
				},
				part: async ({ id, offset }) => {
					const file = ["preview", "render"].map((kind) => output.get(session + kind)).find((x) => x?.id === id);
					if (!file || offset >= file.data.length || (await sourceOf(file.scene)).source !== file.source)
						throw forbidden("輸出已過期，請更新預覽。");
					const part = new Uint8Array(file.data.subarray(offset, offset + chunk));
					if (offset + part.length === file.data.length) {
						for (const [slot, buffer] of output) if (buffer === file) output.delete(slot);
					}
					return part;
				},
				share: async ({ scene, name, camera }) => {
					if (!validCamera(camera)) throw forbidden("視角無效");
					const { source } = await sourceOf(scene);
					shares.set(session, {
						scene,
						source,
						value: JSON.stringify({
							file: scene.name,
							object: name,
							camera,
							coordinates: "Three.js Y-up, vertical FOV in degrees",
						}),
					});
					return null;
				},
			};
		},
		{ admit: admitOwner, untraced: true },
	);
	host.serve(
		Selection,
		(_, principal, _grant, self) => {
			if (principal.kind !== "worker") throw forbidden("Worker only");
			const { session } = principal;
			const runtime = self.registry(ServerRuntime);
			return {
				current: async () => {
					const item = shares.get(session);
					if (!item) return "No selection shared by the owner.";
					const p = await project(runtime.value.dataDir, session);
					if (!p || (await resolveScene(p.folder, item.scene)) !== item.source)
						throw forbidden("Selection expired");
					return item.value;
				},
			};
		},
		{ admit: (_, p) => constant(p.kind === "worker" ? allow({}) : deny("Worker only")), untraced: true },
	);
});

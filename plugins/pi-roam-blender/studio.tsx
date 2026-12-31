import { withAbortSignal, type Context, type SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld, useAction, type Held, useMe, RefreshIcon, LayersIcon } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState, useRef, useEffect, useMemo } from "react";
import { Studio, chunk, type Scene, type Camera } from "./contract.ts";
import { viewport } from "./viewport.ts";
import css from "./studio.module.css";
const fields = ["progress"] as const;
type Viewer = Awaited<ReturnType<typeof viewport>>;
export function StudioPane({ session }: SidePartProps<undefined>) {
	const me = useMe();
	if (me?.kind !== "person" || !me.owner) return <div className={css.center}>僅限 Pi 擁有者</div>;
	return <Connection key={session} session={session} />;
}
export function Connection({ session, path }: { session: SessionId; path?: string }) {
	const params = useMemo(() => ({ session }), [session]);
	const hold = useHeld(Studio, params, fields);
	if (hold.kind !== "ready")
		return <div className={css.center}>{hold.kind === "loading" ? "連接中…" : "Blender 服務無法使用"}</div>;
	return <Panel path={path} held={hold.held} />;
}
async function build(
	held: Held<typeof Studio, typeof fields>,
	ctx: Context,
	scene: Scene,
	kind: "preview" | "render",
	camera?: Camera,
) {
	const reply = await held.plain.build({ scene, kind, ...(camera ? { camera } : {}) }, ctx);
	if (reply.error) return reply.error;
	const out = new Uint8Array(reply.size);
	for (let offset = 0; offset < reply.size; offset += chunk) {
		const bytes = await held.plain.part({ id: reply.id, offset }, ctx);
		if (bytes.length !== Math.min(chunk, reply.size - offset)) return "傳輸中斷，請重試。";
		out.set(bytes, offset);
	}
	return out.buffer;
}
function Panel({ held, path }: { path?: string; held: Held<typeof Studio, typeof fields> }) {
	const action = useAction(held);
	const { error, pending } = action;
	const actions = useRef(action);
	useEffect(() => {
		actions.current = action;
	}, [action]);
	const [files, setFiles] = useState<Scene[]>([]);
	const [scene, pick] = useState<Scene>();
	const [model, setModel] = useState<ArrayBuffer>();
	const [viewer, setViewer] = useState<Viewer>();
	const [selected, select] = useState("");
	const [hidden, hide] = useState(false);

	const [url, setUrl] = useState("");
	const [still, show] = useState(false);
	const [note, say] = useState("");
	const [job, setJob] = useState("");
	const [reload, refresh] = useState(0);
	const canvas = useRef<HTMLCanvasElement>(null);
	const { list, file } = held.plain;
	const latest = useRef(held);
	useEffect(() => {
		latest.current = held;
	}, [held]);
	const progress = held.data.progress;
	function reset() {
		setModel(undefined);
		setUrl("");
		setViewer(undefined);
		select("");
		hide(false);
		show(false);
		say("");
	}
	useEffect(() => {
		const ctrl = new AbortController();
		void actions.current
			.overlap((ctx) => (path ? file({ path }, ctx) : list({}, ctx)))
			.then((r) => {
				if (ctrl.signal.aborted || r.kind !== "done") return;
				const { files: next, error: problem } = r.value;
				setFiles(next);
				say(problem || (!next.length ? "資料夾內沒有 .blend 檔案。" : ""));
				pick((old) => (reload ? next.find((f) => f.name === old?.name) : undefined) ?? next[0]);
				if (path && next[0]) {
					const selectedScene = next[0];
					setJob("匯出預覽");
					void actions.current
						.overlap((ctx) => build(latest.current, withAbortSignal(ctrl.signal, ctx), selectedScene, "preview"))
						.then((result) => {
							if (ctrl.signal.aborted) return;
							setJob("");
							if (result.kind === "done") {
								if (typeof result.value === "string") say(result.value);
								else setModel(result.value);
							}
						});
				}
			});
		return () => {
			ctrl.abort();
		};
	}, [list, file, path, reload]);
	useEffect(() => {
		if (!model || !canvas.current) return;
		const ctrl = new AbortController();
		const element = canvas.current;
		void viewport(
			element,
			model,
			(name) => {
				select(name);
				say("");
			},
			ctrl.signal,
		)
			.then((v) => {
				if (!ctrl.signal.aborted) setViewer(v);
				else v.dispose();
			})
			.catch(() => {
				if (!ctrl.signal.aborted) {
					setModel(undefined);
					say("無法建立 3D 預覽。請確認已啟用 WebGL 2，或直接用場景相機渲染。");
				}
			});
		return () => ctrl.abort();
	}, [model]);
	useEffect(
		() => () => {
			if (url) URL.revokeObjectURL(url);
		},
		[url],
	);
	async function start(kind: "preview" | "render", useView = false) {
		if (!scene || pending) return;
		const camera = useView ? viewer?.camera() : undefined;
		if (useView && !camera) return;
		if (kind === "preview") reset();
		say("");
		setJob(kind === "preview" ? "匯出預覽" : "Cycles 渲染");
		const r = await action.run((ctx) => build(held, ctx, scene, kind, camera));
		setJob("");
		if (r.kind !== "done") return;
		if (typeof r.value === "string") {
			say(r.value);
			return;
		}
		if (kind === "preview") setModel(r.value);
		else {
			setUrl(URL.createObjectURL(new Blob([r.value], { type: "image/png" })));
			show(true);
		}
	}
	async function share() {
		if (!viewer || !scene) return;
		const r = await action.run((ctx) => held.plain.share({ scene, name: selected, camera: viewer.camera() }, ctx));
		if (r.kind === "done") say("已提供給這個對話的 Agent，可請它讀取選取項目。");
	}
	return (
		<section className={css.panel} data-blender-studio="">
			<div className={css.bar}>
				<LayersIcon />
				{path ? (
					<span className={css.name}>{scene?.name}</span>
				) : (
					<select
						aria-label="場景"
						disabled={pending || !files.length}
						value={scene?.name ?? ""}
						onChange={(e) => {
							reset();
							pick(files.find((f) => f.name === e.target.value));
						}}
					>
						{files.map((f) => (
							<option value={f.name} key={f.name}>
								{f.name}
							</option>
						))}
					</select>
				)}
				<button
					type="button"
					aria-label="重新整理場景"
					title="重新整理場景"
					disabled={pending}
					onClick={() => {
						reset();
						refresh((n) => n + 1);
					}}
				>
					<RefreshIcon />
				</button>
				{url && (
					<button type="button" onClick={() => show((v) => !v)}>
						{still ? "返回 3D" : "看成圖"}
					</button>
				)}
			</div>
			<div className={css.stage}>
				<canvas ref={canvas} aria-label="Blender 3D 預覽" />
				{still && url ? (
					<img alt="Cycles 渲染結果" src={url} />
				) : viewer ? (
					<>
						<div className={css.views}>
							{(
								[
									["home", "全景"],
									["top", "俯視"],
									["front", "正面"],
									["camera", "相機構圖"],
								] as const
							).map(([mode, text]) =>
								mode === "camera" && !viewer.hasCamera ? null : (
									<button type="button" key={mode} onClick={() => viewer.view(mode)}>
										{text}
									</button>
								),
							)}
						</div>
						<div className={css.hint}>
							{hidden
								? "僅預覽隱藏 · 渲染仍含原物件"
								: `${viewer.count} 個物件 · 拖曳旋轉 · 右鍵平移 · 滾輪縮放`}
						</div>
					</>
				) : (
					<div className={css.center}>
						{job ? null : model ? (
							"建立 3D 視圖…"
						) : scene ? (
							<>
								<strong>{scene.name}</strong>
								<button
									type="button"
									className={css.primary}
									disabled={pending}
									onClick={() => start("preview")}
								>
									開啟 3D 預覽
								</button>
								<small>唯讀 · 不修改原始場景</small>
							</>
						) : pending ? (
							"讀取場景…"
						) : (
							note
						)}
					</div>
				)}
				{job && (
					<output className={css.busy}>
						<strong>
							{job} {progress > 0 ? `${progress}%` : ""}
						</strong>
						<progress max={100} value={progress > 0 ? progress : undefined} />
						{progress >= 0 && (
							<button type="button" onClick={() => action.overlap((ctx) => held.plain.cancel({}, ctx))}>
								取消
							</button>
						)}
					</output>
				)}
			</div>
			<div className={css.footer}>
				{viewer && !still && (
					<div className={css.controls}>
						<span className={css.name}>{selected || "點選物件"}</span>
						{selected && (
							<>
								<button type="button" onClick={() => viewer.view("focus")}>
									聚焦
								</button>
								<button
									type="button"
									onClick={() => {
										viewer.hide();
										hide(true);
									}}
								>
									隱藏
								</button>
							</>
						)}
						{hidden && (
							<button
								type="button"
								onClick={() => {
									viewer.showAll();
									hide(false);
								}}
							>
								全部顯示
							</button>
						)}
						<button type="button" disabled={pending} onClick={share}>
							{selected ? "分享選取給 Agent" : "分享視角給 Agent"}
						</button>
					</div>
				)}
				{(error || (scene && note)) && <output className={css.notice}>{error || note}</output>}
				{scene && (
					<div className={css.controls}>
						<small>Cycles · 960 px</small>
						{still && url ? (
							<a download={scene.name + ".png"} href={url}>
								下載 PNG
							</a>
						) : (
							<>
								<button type="button" disabled={pending} onClick={() => start("render")}>
									場景相機渲染
								</button>
								{viewer && (
									<button
										type="button"
										className={css.primary}
										disabled={pending}
										onClick={() => start("render", true)}
									>
										渲染目前視角
									</button>
								)}
							</>
						)}
					</div>
				)}
			</div>
		</section>
	);
}

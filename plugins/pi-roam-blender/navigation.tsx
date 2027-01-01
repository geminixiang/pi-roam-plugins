import type { viewport } from "./viewport.ts";
import css from "./studio.module.css";
import type { Mode } from "./walk.ts";
type Viewer = Awaited<ReturnType<typeof viewport>>;
type Props = {
	viewer: Viewer;
	mode: Mode;
	ceiling: boolean;
	setCeiling: (on: boolean) => void;
	height: number;
	setHeight: (meters: number) => void;
	hidden: boolean;
	focus: () => void;
};
const directions = [
	["forward", "向前", "↑"],
	["left", "向左", "←"],
	["back", "向後", "↓"],
	["right", "向右", "→"],
] as const;
function Pad({ viewer, focus }: Pick<Props, "viewer" | "focus">) {
	return (
		<div className={css.pad} aria-label="移動方向">
			{directions.map(([key, label, icon]) => (
				<button
					key={key}
					type="button"
					aria-label={label}
					onPointerDown={(e) => {
						if (e.button !== 0) return;
						e.preventDefault();
						focus();
						e.currentTarget.setPointerCapture(e.pointerId);
						viewer.move(key);
					}}
					onPointerUp={() => viewer.move(null)}
					onPointerCancel={() => viewer.move(null)}
					onLostPointerCapture={() => viewer.move(null)}
					onContextMenu={(e) => e.preventDefault()}
					onKeyDown={(e) => {
						if (e.key === " " || e.key === "Enter") {
							e.preventDefault();
							viewer.move(key);
						}
					}}
					onKeyUp={() => viewer.move(null)}
					onBlur={() => viewer.move(null)}
				>
					{icon}
				</button>
			))}
		</div>
	);
}
export function Navigation({ viewer, mode, height, setHeight, ceiling, setCeiling, hidden, focus }: Props) {
	function roof(on: boolean) {
		viewer.ceiling(on);
		setCeiling(on);
	}
	function orbit(preset: "home" | "top" | "front" | "camera") {
		roof(false);
		viewer.view(preset);
	}
	function enter() {
		roof(viewer.hasCeiling);
		viewer.walk(height);
		focus();
	}
	function place() {
		roof(viewer.hasCeiling);
		viewer.walk(height);
		viewer.place();
		focus();
	}
	function look(action: "up" | "level" | "reset") {
		if (action === "up" && viewer.hasCeiling) roof(true);
		viewer.look(action);
		focus();
	}
	return (
		<>
			<div className={css.views} data-navigation={mode}>
				{mode === "orbit" ? (
					<>
						<button type="button" className={css.enter} onClick={enter}>
							步行
						</button>
						<button type="button" onClick={place}>
							選站位
						</button>
						<button type="button" onClick={() => orbit("home")}>
							全景
						</button>
						<button type="button" onClick={() => orbit("top")}>
							俯視
						</button>
						<button type="button" onClick={() => orbit("front")}>
							正面
						</button>
						{viewer.hasCamera && (
							<button type="button" onClick={() => orbit("camera")}>
								相機構圖
							</button>
						)}
					</>
				) : (
					<>
						<button type="button" onClick={() => orbit("home")}>
							全景
						</button>
						<button type="button" onClick={() => orbit("top")}>
							俯視
						</button>
						{mode === "place" ? (
							<button type="button" onClick={enter}>
								取消選位
							</button>
						) : (
							<>
								<button type="button" onClick={place}>
									選站位
								</button>
								<button type="button" className={css.enter} onClick={() => look("up")}>
									看天花板
								</button>
								<button type="button" onClick={() => look("level")}>
									回正
								</button>
								<button type="button" onClick={() => look("reset")}>
									重置
								</button>
							</>
						)}
					</>
				)}
				{viewer.hasCeiling && mode !== "place" && (
					<button
						type="button"
						aria-pressed={ceiling}
						onClick={() => {
							roof(!ceiling);
							focus();
						}}
					>
						{ceiling ? "隱藏天花板" : "顯示天花板"}
					</button>
				)}
			</div>
			{mode === "walk" ? (
				<>
					<Pad viewer={viewer} focus={focus} />
					<div className={css.walkInfo}>
						<span>拖曳轉頭 · WASD / 方向鍵</span>
						<label>
							眼高 {height.toFixed(2)} m
							<input
								aria-label="眼高（公尺）"
								type="range"
								min="0.7"
								max="2.1"
								step="0.05"
								value={height}
								onChange={(e) => {
									const value = e.target.valueAsNumber;
									setHeight(value);
									viewer.walk(value);
								}}
								onPointerUp={focus}
							/>
						</label>
					</div>
				</>
			) : (
				<div className={css.hint}>
					{mode === "place"
						? "點一下想站的位置"
						: hidden
							? "僅預覽隱藏 · 渲染仍含原物件"
							: `${viewer.count} 個物件 · 拖曳旋轉 · 右鍵平移 · 滾輪縮放`}
				</div>
			)}
		</>
	);
}

import {
	Popover,
	usePopup,
	ErrorLine,
	type ThingViewProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import type { MapKind, Service, Spec } from "./contract.ts";
import { messages } from "./messages.ts";
import { validate } from "./model.ts";
import { layout, curve, spark, W, H } from "./layout.ts";
import styles from "./map.module.css";
export const read = ["snapshot"] as const;
const colors = { unknown: "#8393a6", healthy: "#168268", busy: "#3673bf", warning: "#b66612", offline: "#ca4454" };
const identity = { x: 0, y: 0, k: 1 };
const pair = (a: string, b: string) => `${a}:${b}`;
function download(svg: SVGSVGElement, width: number, height: number) {
	const copy = svg.cloneNode(true);
	if (!(copy instanceof SVGSVGElement)) return;
	copy.setAttribute("viewBox", `0 0 ${width} ${height}`);
	copy.setAttribute("width", String(width));
	copy.setAttribute("height", String(height));
	copy.setAttribute("style", "background:#f5f7f9");
	const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }));
	const a = document.createElement("a");
	a.href = url;
	a.download = "system-map.svg";
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function Card({ node, selected, choose }: { node: Service; selected: boolean; choose: () => void }) {
	const { t } = useMessages(messages);
	const status = node.status ?? "unknown";
	const color = colors[status];
	const values = node.values ?? [];
	const latest = values.at(-1);
	const line = spark(values);
	return (
		<g
			role="treeitem"
			aria-label={`${node.name} · ${t(status)}`}
			aria-selected={selected}
			tabIndex={0}
			data-service={node.id}
			onClick={choose}
			onKeyDown={(e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					choose();
				}
			}}
		>
			<title>{[node.name, node.detail, node.note].filter(Boolean).join(" · ")}</title>
			<rect
				x="0"
				y="0"
				width={W}
				height={H}
				rx="14"
				fill="#ffffff"
				stroke={selected ? "#28776c" : "#ccd7df"}
				strokeWidth={selected ? 2.5 : 1}
			/>
			<circle cx="16" cy="19" r="4" fill={color} />
			<text x="27" y="23" fill={color} fontSize="13" fontWeight="600">
				{t(status)}
			</text>
			{node.note && (
				<text x={W - 22} y="24" fill="#42736d" fontSize="17">
					✦
				</text>
			)}
			<text
				x="12"
				y="50"
				fill="#203548"
				fontSize="17"
				fontWeight="650"
				{...(node.name.length > 16 ? { textLength: W - 25, lengthAdjust: "spacingAndGlyphs" as const } : {})}
			>
				{node.name}
			</text>
			{latest === undefined ? (
				<text
					x="12"
					y="78"
					fill="#546a7d"
					fontSize="12"
					{...((node.detail ?? "").length > 22
						? { textLength: W - 25, lengthAdjust: "spacingAndGlyphs" as const }
						: {})}
				>
					{node.detail || t("unavailable")}
				</text>
			) : (
				<>
					<polyline stroke={color} strokeWidth="2.2" fill="none" strokeLinejoin="round" points={line} />
					<circle
						cx={values.length > 1 ? 102 : 12}
						cy={line.split(" ").at(-1)?.split(",")[1]}
						r="3"
						fill={color}
					/>
					<text
						x={W - 12}
						y="84"
						textAnchor="end"
						fontSize="13"
						fill="#334b62"
						fontWeight="600"
						{...(`${latest}${node.unit ?? ""}`.length > 9
							? { textLength: 68, lengthAdjust: "spacingAndGlyphs" as const }
							: {})}
					>
						{latest} {node.unit}
					</text>
				</>
			)}
		</g>
	);
}
export function Diagram({ held }: ThingViewProps<typeof MapKind, typeof read>) {
	const { t } = useMessages(messages);
	const { spec, revision, updated } = held.data.snapshot;
	const menu = usePopup();
	const edit = held.can.edit;
	const action = useAction(held);
	const [draft, setDraft] = useState<{ text: string; revision: number }>();
	const [error, setError] = useState("");
	const [selection, setSelection] = useState<{ node?: string; path?: string; focus?: string }>({});
	const [camera, setCamera] = useState(identity);
	const svg = useRef<SVGSVGElement>(null);
	const origin = useRef({ x: 0, y: 0 });
	const drag = useRef<{ x: number; y: number; id: number } | undefined>(undefined);
	const arrow = useId().replace(/[^a-z0-9]/gi, "");
	const [vertical, setVertical] = useState(false);
	useEffect(() => {
		const el = svg.current;
		if (!el) return;
		const observer = new ResizeObserver((entries) => {
			const box = entries[0]?.contentRect;
			if (box) setVertical(box.width < 650 && box.height > box.width * 0.7);
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, []);
	const { points, width, height } = useMemo(() => layout(spec, vertical), [spec, vertical]);
	const following = selection.focus !== spec.focus;
	const selected = following ? spec.focus : selection.node;
	const path = following ? undefined : spec.paths?.find((p) => p.name === selection.path);
	const service = spec.nodes.find((n) => n.id === selected);
	const route = new Set(path?.via.slice(1).map((id, i) => pair(path.via[i] ?? "", id)));
	const nearby = new Set<string>(path?.via ?? []);
	if (service)
		for (const { from, to } of spec.edges) {
			if (from === selected || to === selected) {
				nearby.add(from);
				nearby.add(to);
			}
		}
	if (service) nearby.add(service.id);
	const focus = (id?: string) => setSelection({ node: id, focus: spec.focus });
	const zoom = useCallback(
		(factor: number) => setCamera((old) => ({ ...old, k: Math.min(6, Math.max(0.4, old.k * factor)) })),
		[],
	);
	useEffect(() => {
		const el = svg.current;
		if (!el) return;
		const wheel = (e: WheelEvent) => {
			e.preventDefault();
			zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12);
		};
		el.addEventListener("wheel", wheel, { passive: false });
		return () => el.removeEventListener("wheel", wheel);
	}, [zoom]);
	const move = (e: PointerEvent<SVGSVGElement>) => {
		const before = drag.current;
		if (!before || before.id !== e.pointerId) return;
		const scale = e.currentTarget.getScreenCTM()?.a ?? 1;
		if (!scale) return;
		const dx = (e.clientX - before.x) / scale,
			dy = (e.clientY - before.y) / scale;
		drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
		setCamera((c) => ({ ...c, x: c.x - dx, y: c.y - dy }));
	};
	const reload = () => {
		setError("");
		setDraft({ revision, text: JSON.stringify(spec, null, 2) });
	};
	function save() {
		if (!draft || !edit || draft.revision !== revision) return;
		let parsed: Spec;
		try {
			parsed = validate(JSON.parse(draft.text));
		} catch (e) {
			setError(String(e));
			return;
		}
		void action.run(async (ctx) => {
			await edit.write({ revision, spec: parsed }, ctx);
			setDraft(undefined);
			setSelection({});
			setCamera(identity);
		});
	}
	const viewWidth = width / camera.k,
		viewHeight = height / camera.k;
	return (
		<div className={styles.root} data-system-map="" data-main-foot="">
			{!draft && (
				<Popover.Root popup={menu}>
					<Popover.Trigger aria-label={t("options")} className={styles.trigger}>
						⋯
					</Popover.Trigger>
					<Popover.Portal>
						<Popover.Positioner side="bottom" align="end" sideOffset={4}>
							<Popover.Popup className={styles.menu} data-map-options="">
								<Popover.Title className={styles.title}>{spec.title}</Popover.Title>
								<small>
									{spec.sample ? t("sample") : t("snapshot")} · r{revision} ·{" "}
									{new Date(updated).toLocaleString()}
								</small>
								{spec.paths?.length ? (
									<select
										aria-label={t("all")}
										value={path?.name ?? ""}
										onChange={(e) => {
											setSelection({ path: e.target.value, focus: spec.focus });
											menu.onOpenChange(false);
										}}
									>
										<option value="">{t("all")}</option>
										{spec.paths.map((p) => (
											<option key={p.name}>{p.name}</option>
										))}
									</select>
								) : null}
								<div className={styles.actions}>
									<button type="button" aria-label={t("out")} onClick={() => zoom(0.8)}>
										−
									</button>
									<button
										type="button"
										onClick={() => {
											setCamera(identity);
											menu.onOpenChange(false);
										}}
									>
										{t("fit")}
									</button>
									<button type="button" aria-label={t("in")} onClick={() => zoom(1.25)}>
										+
									</button>
								</div>
								{edit && (
									<button
										type="button"
										onClick={() => {
											menu.onOpenChange(false);
											reload();
										}}
									>
										{t("edit")}
									</button>
								)}
								<button
									type="button"
									onClick={() => {
										if (svg.current) download(svg.current, width, height);
										menu.onOpenChange(false);
									}}
								>
									{t("export")}
								</button>
							</Popover.Popup>
						</Popover.Positioner>
					</Popover.Portal>
				</Popover.Root>
			)}
			<div className={styles.stage}>
				<svg
					ref={svg}
					role="tree"
					aria-multiselectable="true"
					viewBox={`${(width - viewWidth) / 2 + camera.x} ${(height - viewHeight) / 2 + camera.y} ${viewWidth} ${viewHeight}`}
					aria-label={spec.title}
					tabIndex={0}
					fontFamily="ui-sans-serif, sans-serif"
					onPointerDown={(e) => {
						if ((e.target as Element).closest("[data-service]")) return;
						e.currentTarget.setPointerCapture(e.pointerId);
						origin.current = { x: e.clientX, y: e.clientY };
						drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
					}}
					onPointerUp={(e) => {
						if (
							drag.current &&
							Math.abs(e.clientX - origin.current.x) + Math.abs(e.clientY - origin.current.y) < 4
						)
							focus();
					}}
					onPointerMove={move}
					onLostPointerCapture={() => {
						drag.current = undefined;
					}}
					onDoubleClick={() => setCamera(identity)}
					onKeyDown={(e) => {
						if (["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(e.key)) {
							const cards = Array.from(e.currentTarget.querySelectorAll<SVGGElement>("[data-service]"));
							const at = cards.findIndex((el) => el === e.target);
							const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
							cards[(at + step + cards.length) % cards.length]?.focus();
							e.preventDefault();
						}
						if (e.key === "0") setCamera(identity);
						if (e.key === "+") zoom(1.25);
						if (e.key === "-") zoom(0.8);
						if (e.key === "Escape") focus();
					}}
				>
					<title>{`${spec.title} · ${spec.sample ? t("sample") : t("snapshot")} · r${revision}`}</title>
					{spec.sample && (
						<text x={width - 10} y="15" textAnchor="end" fontSize="12" fill="#788c99">
							{t("sample")}
						</text>
					)}
					<defs>
						{["#99adbc", "#197c70"].map((color, i) => (
							<marker
								key={color}
								id={arrow + i}
								markerWidth="7"
								markerHeight="7"
								refX="6"
								refY="3"
								orient="auto"
							>
								<path d="M0 0 L6 3 L0 6Z" fill={color} />
							</marker>
						))}
					</defs>
					{spec.edges.map(({ from, to }) => {
						const a = points.get(from),
							b = points.get(to);
						const on = path ? route.has(pair(from, to)) : selected === from || selected === to;
						return a && b ? (
							<path
								key={pair(from, to)}
								d={curve(a, b, vertical)}
								stroke={on ? "#197c70" : "#99adbc"}
								strokeWidth={on ? 2.7 : 1.6}
								opacity={nearby.size && !on ? 0.3 : 1}
								fill="none"
								markerEnd={`url(#${arrow + Number(on)})`}
							/>
						) : null;
					})}
					{spec.nodes.map((n) => {
						const pos = points.get(n.id);
						return pos ? (
							<g
								key={n.id}
								transform={`translate(${pos.x} ${pos.y})`}
								opacity={nearby.size && !nearby.has(n.id) ? 0.42 : 1}
							>
								<Card
									node={n}
									selected={selected === n.id || !!path?.via.includes(n.id)}
									choose={() => focus(selected === n.id ? undefined : n.id)}
								/>
							</g>
						) : null;
					})}
				</svg>
				{draft && (
					<div className={styles.editor}>
						<textarea
							value={draft.text}
							aria-label={t("custom")}
							onChange={(e) => {
								setDraft({ ...draft, text: e.target.value });
								setError("");
							}}
							onKeyDown={(e) => {
								if ((e.metaKey || e.ctrlKey) && e.key === "s") {
									e.preventDefault();
									save();
								}
							}}
						/>
						{error && <span role="alert">{error}</span>}
						{draft.revision !== revision && <span role="alert">{t("conflict")}</span>}
						<ErrorLine text={action.error} />
						<div className={styles.actions}>
							{draft.revision !== revision && (
								<button type="button" onClick={reload}>
									{t("reload")}
								</button>
							)}
							<button type="button" onClick={() => setDraft(undefined)}>
								{t("cancel")}
							</button>
							<button type="button" disabled={action.pending || draft.revision !== revision} onClick={save}>
								{t("save")}
							</button>
						</div>
					</div>
				)}
			</div>
			{service && !draft && (service.note || service.detail) && (
				<aside className={styles.info}>
					<button type="button" aria-label={t("clear")} onClick={() => focus()}>
						×
					</button>
					<strong>{service.name}</strong>
					{service.detail && <span> · {service.detail}</span>}
					{service.note && <p>{service.note}</p>}
				</aside>
			)}
		</div>
	);
}

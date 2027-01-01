import { checkValue, idOf, SessionId } from "@earendil-works/pi-roam/v1";
import { ThisDevice, Machine } from "@earendil-works/pi-roam/v1/environments";
import { useThings, useMe } from "@earendil-works/pi-roam/v1/web";
import type { FileViewerProps } from "@earendil-works/pi-roam/v1/web/files";
import { useEffect, useRef, useState } from "react";
import { Connection } from "./studio.tsx";
import css from "./studio.module.css";
type Location = { session: SessionId; machine: string };
export function BlendFile({ file, onStatus }: FileViewerProps) {
	const root = useRef<HTMLDivElement>(null);
	const [place, set] = useState<Location>();
	const me = useMe();
	useEffect(() => {
		const session = root.current?.closest<HTMLElement>("[data-coding-session]")?.dataset.codingSession;
		const pane = root.current?.closest<HTMLElement>("[data-coding-view]")?.dataset.codingView;
		const machine = pane?.match(/^side:pi\.files\.file\/([^/]+)\//)?.[1];
		if (!session || checkValue(SessionId, session) !== undefined || !machine) {
			onStatus({ kind: "failed", text: "請在對話的檔案分頁開啟此場景。" });
			return;
		}
		set({ session: session as SessionId, machine });
		onStatus({ kind: "shown" });
	}, [onStatus]);
	return (
		<div className={css.file} ref={root}>
			{place &&
				(me?.kind === "person" && me.owner ? (
					<Local key={JSON.stringify([file.path, file.size])} place={place} path={file.path} />
				) : (
					<div className={css.center}>僅限 Pi 擁有者</div>
				))}
		</div>
	);
}
function Local({ place, path }: { place: Location; path: string }) {
	const devices = useThings(place.session, { kind: ThisDevice });
	if (devices.kind === "loading") return null;
	if (devices.kind !== "ready" || !devices.rows.some((d) => idOf(Machine, d) === place.machine))
		return <div className={css.center}>只能預覽 Pi 主機上的 Blender 檔案。</div>;
	return <Connection session={place.session} path={path} />;
}

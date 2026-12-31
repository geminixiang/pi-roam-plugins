import { Chip, Collapsible, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { type SessionId, matchesWords } from "@earendil-works/pi-roam/v1";
import {
	SearchField,
	ArchiveIcon,
	UnarchiveIcon,
	ChevronRightIcon,
	createPortal,
	Popover,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComposerButtonProps, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useEffect, useLayoutEffect, useRef, useState } from "react";

import css from "./panel.module.css";

import { words } from "../activity-plugin.ts";
const MAIN = ["main"] as const;
type SessionBar = ComponentType<{ session: SessionId }>;
function MainOnly({
	session,
	conversation,
	Bar,
}: {
	session: SessionId;
	conversation: ComposerButtonProps["where"]["conversation"];
	Bar: SessionBar;
}) {
	const agent = useSessionAgent(session, MAIN);
	return agent.kind === "ready" && conversation !== undefined && agent.held.data.main === conversation ? (
		<Bar session={session} />
	) : null;
}
export function sessionActivity(Bar: SessionBar) {
	return function SessionActivity({ where }: ComposerButtonProps) {
		return where.session ? (
			<MainOnly key={where.session} session={where.session} conversation={where.conversation} Bar={Bar} />
		) : null;
	};
}
export type Activity = {
	id: string;
	label: string;
	status: string;
	startedAt: number;
	archived: boolean;
	subtitle?: string;
	stop?: () => Promise<unknown>;
	archive?: (value: boolean) => Promise<unknown>;
	open?: () => void;
	read?: (known?: string) => Promise<{ version: string; output: string } | null>;
	exitCode?: number | null;
};
const isLive = (item: Activity) => ["running", "stopping", "asking"].includes(item.status);
function TaskOutput({ read, live }: { read: NonNullable<Activity["read"]>; live: boolean }) {
	const { t } = useMessages(words);
	const [log, setLog] = useState<string>();
	const [failed, setFailed] = useState(false);
	const latest = useRef(read);
	useLayoutEffect(() => {
		latest.current = read;
	});
	useEffect(() => {
		let closed = false;
		let busy = false;
		let known: string | undefined;
		let timer: ReturnType<typeof setTimeout>;
		const load = async () => {
			clearTimeout(timer);
			if (document.hidden || busy || closed) return;
			busy = true;
			try {
				const result = await latest.current(known);
				if (closed) return;
				if (result) {
					known = result.version;
					setLog(result.output);
				}
				setFailed(false);
			} catch {
				if (closed) return;
				known = undefined;
				setLog(undefined);
				setFailed(true);
			} finally {
				busy = false;
			}
			if (!closed && live && !document.hidden) timer = setTimeout(() => void load(), 1000);
		};
		const resume = () => void load();
		document.addEventListener("visibilitychange", resume);
		window.addEventListener("online", resume);
		resume();
		return () => {
			closed = true;
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", resume);
			window.removeEventListener("online", resume);
		};
	}, [live]);
	if (failed) return <div role="alert">{t("activityerror")}</div>;
	return <pre>{log === undefined ? t("activityloading") : log || t("activityempty")}</pre>;
}
export function ActivityPanel({ items, kind }: { items: readonly Activity[]; kind: "acp" | "background" }) {
	return items.some((item) => !item.archived || isLive(item)) ? <Summary tasks={items} kind={kind} /> : null;
}
function Summary({ tasks, kind }: { tasks: readonly Activity[]; kind: "acp" | "background" }) {
	const { t } = useMessages(words);
	const title = kind === "acp" ? "ACP" : t("activitytitle");
	const list = useRef<HTMLDivElement>(null);
	const marker = useRef<HTMLSpanElement>(null);
	const [dock, setDock] = useState<HTMLElement | null>(null);
	const [selected, select] = useState("");
	const [pending, setPending] = useState(false);
	const [problem, setProblem] = useState(false);
	const [now, tick] = useState(Date.now);
	const popup = usePopup();
	const [query, filter] = useState("");
	const open = popup.open;
	useLayoutEffect(() => {
		const composer = marker.current?.closest("[data-composer-below]")?.previousElementSibling;
		const line = composer?.previousElementSibling;
		const first = line?.firstElementChild;
		if (!(first instanceof HTMLElement) || !line?.querySelector("[data-coding-here],[data-subagents-bar]")) return;
		const place = () => setDock(first.querySelector<HTMLElement>(":scope > [data-subagents-bar]") ?? first);
		place();
		const changes = new MutationObserver(place);
		changes.observe(first, { childList: true });
		return () => changes.disconnect();
	}, []);
	useEffect(() => {
		if (!open) return;
		const timer = setInterval(() => tick(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [open]);
	const visible = tasks.filter((item) => !item.archived || isLive(item));
	const allActive = visible.filter(isLive);
	const asking = allActive.some((item) => item.status === "asking");
	const matches = visible.filter((item) => !query || matchesWords(item.label + " " + (item.subtitle ?? ""), query));
	const archived = new Set(tasks.filter((item) => item.archived && !isLive(item)).map((item) => item.id));
	const active = matches
		.filter(isLive)
		.toSorted((a, b) => Number(b.status === "asking") - Number(a.status === "asking"));
	const finished = matches.filter((row) => !isLive(row) && !archived.has(row.id));
	const done = finished.filter((row) => row.status === "succeeded" || row.status === "stopped");
	const failed = finished.filter((row) => row.status !== "succeeded" && row.status !== "stopped");
	const grouped = [active, done, failed].filter((group) => group.length).length > 1;
	const hidden = tasks.filter((row) => archived.has(row.id));
	const archive = (ids: string[], action: "archive" | "restore") => {
		setProblem(false);
		if (pending) return;
		setPending(true);
		if (ids.includes(selected)) select("");
		list.current?.focus({ preventScroll: true });
		void Promise.all(ids.map(async (id) => tasks.find((item) => item.id === id)?.archive?.(action === "archive")))
			.catch(() => setProblem(true))
			.finally(() => setPending(false));
	};
	const row = (task: Activity) => {
		const { id, status, exitCode, label, startedAt } = task;
		const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
		const age = !startedAt
			? ""
			: seconds < 60
				? t("activitynow")
				: seconds < 3600
					? t("activityago", Math.floor(seconds / 60))
					: t("activityhours", Math.floor(seconds / 3600));
		const expanded = id === selected;
		const restoring = archived.has(id);
		const actionLabel = `${restoring ? t("activityrestore") : t("activityarchive")} ${label}`;
		const state =
			status === "asking"
				? t("activityasking")
				: status === "failed"
					? t("activityfailed")
					: status === "stopped"
						? t("activitystopped")
						: status === "timed-out"
							? t("activitytimeout")
							: status === "lost"
								? t("activitylost")
								: "";
		return (
			<div key={id} className={css.item}>
				<div className={css.row}>
					<button
						type="button"
						className={css.name}
						aria-expanded={task.open ? undefined : expanded}
						onClick={() => {
							setProblem(false);
							if (task.open) {
								popup.onOpenChange(false);
								task.open();
								return;
							}
							select(expanded ? "" : id);
						}}
					>
						<span>
							{label} {task.subtitle && <small>{task.subtitle}</small>}
						</span>
						{state && <small data-error={status !== "stopped"}>{state}</small>}
						<time title={new Date(startedAt).toLocaleString()}>
							{isLive(task) ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : age}
						</time>
					</button>
					{isLive(task) ? (
						task.stop && (
							<button
								type="button"
								disabled={status === "stopping" || !task.stop}
								onClick={() => {
									setProblem(false);
									void task.stop?.().catch(() => setProblem(true));
								}}
							>
								{t("activitystop")}
							</button>
						)
					) : (
						<Tooltip.Root>
							<Tooltip.Trigger
								render={
									<IconButton
										className={css.archive}
										aria-label={actionLabel}
										disabled={pending || !task.archive}
										hierarchy="tertiary"
										onClick={() => archive([id], restoring ? "restore" : "archive")}
									/>
								}
							>
								{restoring ? <UnarchiveIcon /> : <ArchiveIcon />}
							</Tooltip.Trigger>
							<Tooltip.Portal>
								<Tooltip.Positioner>
									<Tooltip.Popup>{actionLabel}</Tooltip.Popup>
								</Tooltip.Positioner>
							</Tooltip.Portal>
						</Tooltip.Root>
					)}
				</div>
				{expanded && open && task.read && (
					<div className={css.details}>
						{exitCode !== null && <small>Exit code {exitCode}</small>}
						<TaskOutput read={task.read} live={isLive(task)} />
					</div>
				)}
			</div>
		);
	};
	const chip = (
		<div className={css.bar} data-background-bar={kind === "background" ? "" : undefined} data-activity-bar={kind}>
			<Popover.Root popup={popup}>
				<Popover.Trigger
					render={
						<Chip.Root
							variant="soft"
							render={<button aria-label={asking ? `${title} · ${t("activityasking")}` : title} type="button" />}
							className={css.chip}
						/>
					}
				>
					<Chip.Icon>
						<WorkingMark working={allActive.length > 0} />
					</Chip.Icon>
					<Chip.Label>
						{title} · {asking ? t("activityasking") : allActive.length || visible.length}
					</Chip.Label>
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Positioner
						side="top"
						align="start"
						anchor={dock ?? marker}
						sideOffset={8}
						collisionAvoidance={{ side: "none" }}
					>
						<Popover.Popup
							className={css.panel}
							data-background-panel={kind === "background" ? "" : undefined}
							data-activity-panel={kind}
						>
							<Popover.Title className={css.title}>{kind === "acp" ? t("activityacp") : title}</Popover.Title>
							{(visible.length > 8 || query !== "") && (
								<SearchField value={query} onChange={filter} placeholder={t("activitysearch")} />
							)}
							<div className={css.list} ref={list} tabIndex={-1}>
								{problem && <div role="alert">{t("activityerror")}</div>}
								{failed.length > 0 && grouped && <div className={css.heading}>{t("activityfailed")}</div>}
								{failed.map(row)}
								{active.length > 0 && grouped && <div className={css.heading}>{t("activityrunning")}</div>}
								{active.map(row)}
								{done.length > 0 && (grouped || done.length > 1) && (
									<div className={css.heading}>
										{t("activitydone")}
										{done.length > 1 && !query && done.every((x) => x.archive) && (
											<button
												type="button"
												disabled={pending}
												onClick={() =>
													archive(
														done.map((x) => x.id),
														"archive",
													)
												}
											>
												{t("activityall")}
											</button>
										)}
									</div>
								)}
								{done.map(row)}
								<Collapsible.Root>
									<Collapsible.Trigger className={css.fold}>
										{t("activityarchived")}
										<ChevronRightIcon className={css.chevron} />
									</Collapsible.Trigger>
									<Collapsible.Panel>
										{hidden.length ? hidden.map(row) : <small>{t("activitynoArchives")}</small>}
									</Collapsible.Panel>
								</Collapsible.Root>
							</div>
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</div>
	);
	return (
		<span ref={marker} className={css.marker}>
			{dock ? createPortal(chip, dock) : chip}
		</span>
	);
}

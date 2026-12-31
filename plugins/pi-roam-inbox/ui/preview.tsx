import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { Button } from "@earendil-works/elanor-react";
import { SheetFrame, useAction, useHeld, useMe, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { threadPath } from "../brief/github-thread.ts";
import { messages } from "../i18n/messages.ts";
import { GitHubPreview, previewURL, type Discussion } from "../preview.ts";
import styles from "./preview.module.css";

const sheetName = "geminixiang.inbox.github";
const none = [] as const;
export function Preview() {
	const me = useMe();
	return me?.kind === "person" && me.owner ? <Links /> : null;
}
function Links() {
	const sheet = useSheet();
	const [link, setLink] = useState<string>();
	const present = useEffectEvent((url: string) => {
		setLink(url);
		sheet.open(sheetName, { ended: () => setLink(undefined) });
	});
	useEffect(() => {
		const follow = (e: MouseEvent) => {
			if (!e.isTrusted || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)
				return;
			const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
			if (
				!(a instanceof HTMLAnchorElement) ||
				!a.closest("[data-inbox],[data-transcript-scroller]") ||
				a.closest("[data-gh-preview]") ||
				!previewURL(a.href)
			)
				return;
			e.preventDefault();
			e.stopPropagation();
			present(a.href);
		};
		document.addEventListener("click", follow, true);
		return () => document.removeEventListener("click", follow, true);
	}, []);
	if (!sheet.isOpen(sheetName) || !link) return null;
	return <PreviewSheet key={link} link={link} onClose={() => sheet.close()} />;
}
function PreviewSheet({ link, onClose }: { link: string; onClose: () => void }) {
	const held = useHeld(GitHubPreview, {}, none);
	const access = held.kind === "ready" ? held.held.plain : undefined;
	const action = useAction(access);
	const [reading, setReading] = useState<{ thread: Discussion; fetchedAt: number }>();
	async function load(refresh: boolean) {
		if (!access) return;
		const result = await action.run((ctx) => access.readWithPeople({ url: previewURL(link) ?? "", refresh }, ctx));
		if (result.kind === "done") setReading(result.value);
	}
	const started = useRef(false);
	const start = useEffectEvent(() => void load(false));
	useEffect(() => {
		if (!access || started.current) return;
		started.current = true;
		start();
	}, [access]);
	const thread = reading?.thread;
	const path = threadPath(thread?.url ?? link);
	return (
		<SheetFrame title={path?.repo.slice(6) ?? "GitHub"} onClose={onClose}>
			<Reader
				link={link}
				thread={thread}
				fetchedAt={reading?.fetchedAt}
				failed={action.error !== undefined || held.kind === "failed" || held.kind === "unavailable"}
				pending={action.pending || held.kind === "loading"}
				retry={() => void load(true)}
			/>
		</SheetFrame>
	);
}
function Reader({
	link,
	thread,
	fetchedAt,
	pending,
	failed,
	retry,
}: {
	link: string;
	thread: Discussion | undefined;
	fetchedAt: number | undefined;
	pending: boolean;
	failed: boolean;
	retry: () => void;
}) {
	const { t } = useMessages(messages);
	const hash = new URL(link).hash;
	const path = threadPath(thread?.url ?? link);
	const latest = useRef<HTMLElement>(null);
	const target = useRef<HTMLElement>(null);
	useEffect(() => {
		if (!thread || !hash) return;
		const id = requestAnimationFrame(() => target.current?.scrollIntoView({ block: "start" }));
		return () => cancelAnimationFrame(id);
	}, [thread, hash]);
	const entries = thread?.conversation ?? [];
	const state = thread?.state === "open" && thread.draft ? "draft" : thread?.state;
	return (
		<div data-gh-preview="" className={styles.reader}>
			{thread && (
				<h2 className={styles.title}>
					{thread.title} <span>#{path?.number}</span>
				</h2>
			)}
			<div className={styles.meta}>
				{state && (
					<span
						className={styles.state}
						data-state={state}
						data-pull={path?.pull}
						aria-label={`${path?.pull ? "PR" : "Issue"} · ${t(state)}`}
					>
						<svg
							width="16"
							height="16"
							viewBox="0 0 16 16"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.5"
							aria-hidden="true"
						>
							{path?.pull ? (
								<>
									<circle cx="4" cy="3" r="1.6" />
									<circle cx="4" cy="13" r="1.6" />
									<circle cx="12" cy={state === "merged" ? 8 : 13} r="1.6" />
									<path d={state === "merged" ? "M4 5v6M4 5q1 3 6 3" : "M4 5v6m8 0V6q0-3-3-3H8m2-2L8 3l2 2"} />
								</>
							) : (
								<>
									<circle cx="8" cy="8" r="6.3" />
									{state === "closed" ? (
										<path d="M5 8l2 2 4-4" />
									) : (
										<circle cx="8" cy="8" r="1" fill="currentColor" />
									)}
								</>
							)}
						</svg>
						{t(state)}
					</span>
				)}
				{thread && <strong>{thread.author}</strong>}
				{entries.length > 0 && (
					<button
						type="button"
						onClick={() => latest.current?.scrollIntoView({ block: "start" })}
						title={t("latestComment")}
					>
						{t("previewComments", entries.length)} ↓
					</button>
				)}
				<div className={styles.actions}>
					{fetchedAt !== undefined && (
						<button type="button" disabled={pending} onClick={retry} title={new Date(fetchedAt).toLocaleString()}>
							{new Date(fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}{" "}
							· {t("previewRefresh")}
						</button>
					)}
					<a href={link} target="_blank" rel="noreferrer">
						{t("previewExternal")}
					</a>
				</div>
			</div>
			{failed && (
				<div role="alert">
					{t("previewFail")}{" "}
					<Button disabled={pending} onClick={retry}>
						{t("previewRetry")}
					</Button>
				</div>
			)}
			{thread ? (
				<div className={styles.layout}>
					<aside className={styles.people}>
						{path?.pull && <People title={t("reviewers")} names={thread.reviewers} empty={t("noRequests")} />}
						<People title={t("assignees")} names={thread.assignees} empty={t("unassigned")} />
					</aside>
					<section className={styles.timeline}>
						<article>
							<header>
								<Author name={thread.author} />
								<span>{t("previewBody")}</span>
							</header>
							<div className={styles.body}>
								<Markdown text={thread.body || t("previewEmpty")} components={imageLinks} breaks />
							</div>
						</article>
						{entries.map(({ by, at, said, review, link: source }, i) => {
							const highlighted = !!hash && source?.endsWith(hash);
							return (
								<article
									key={source || i}
									ref={(el) => {
										if (highlighted) target.current = el;
										if (i === entries.length - 1) latest.current = el;
									}}
									data-gh-target={highlighted ? "" : undefined}
								>
									<header>
										<Author name={by} />
										{review ? (
											<span className={styles.review} data-review={review}>
												{review.replaceAll("_", " ")}
											</span>
										) : (
											<span>{t("commented")}</span>
										)}
										<time title={at}>
											{at && new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
										</time>
									</header>
									{said && (
										<div className={styles.body}>
											<Markdown text={said} components={imageLinks} breaks />
										</div>
									)}
								</article>
							);
						})}
						{!entries.length && <p>{t("noComments")}</p>}
					</section>
				</div>
			) : (
				!failed && <output>{t("previewLoading")}</output>
			)}
		</div>
	);
}
function People({ title, names, empty }: { title: string; names: readonly string[]; empty: string }) {
	const { t } = useMessages(messages);
	return (
		<div>
			<h3>{title}</h3>
			{names.length ? (
				names.map((name) => (
					<strong key={name}>{name.startsWith("team ") ? t("reviewTeam", name.slice(5)) : `@${name}`}</strong>
				))
			) : (
				<span>{empty}</span>
			)}
		</div>
	);
}

function Author({ name }: { name: string }) {
	const hue = Array.from(name).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0);
	return (
		<>
			<span aria-hidden="true" className={styles.avatar} style={{ background: `hsl(${hue} 36% 39%)` }}>
				{name.charAt(0).toUpperCase()}
			</span>
			<strong>{name}</strong>
		</>
	);
}

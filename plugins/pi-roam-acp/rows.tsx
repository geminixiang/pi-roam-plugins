// The transcript's rows, from the parts a Pi session's are made of: Elanor's `Message` for what was said, its `Ticker`
// for a run of steps, and Pi Roam's own sender line, working mark and answer foot.
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Collapsible, CopyButton, IconButton, Message, Ticker, Tooltip } from "@earendil-works/elanor-react";
import {
	AutoAwesomeIcon,
	BuildIcon,
	DescriptionIcon,
	EditIcon,
	ErrorLine,
	ExpandMoreIcon,
	ReplyIcon,
	SearchIcon,
	TerminalIcon,
	useMe,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { AnswerFoot, type AnswerFootProps, SenderLine, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, type ReactElement, type SyntheticEvent, useEffect, useMemo, useState } from "react";
import type { FileChange, Item, ToolKind } from "./contract.ts";
import { differing } from "./differing.ts";
import { callsOf } from "./groups.ts";
import { messages } from "./messages.ts";
import styles from "./session-view.module.css";

export type QuoteAnswer = (key: string, markdown: string) => void;

export const ItemRow = memo(function ItemRow({
	item,
	quote,
}: {
	readonly item: Item;
	readonly quote: QuoteAnswer | undefined;
}) {
	switch (item.kind) {
		case "user":
			return <Said item={item} />;
		case "agent":
			return <Answer item={item} quote={quote} />;
		case "error":
			return <ErrorLine text={item.text} />;
		default:
			return null;
	}
});

/** When something was said, as a Pi session writes it: the time today, the day too before that. */
function useTime(at: number): { readonly label: string; readonly dateTime: string } {
	const { t } = useMessages(messages);
	const [today] = useState(() => new Date().setHours(0, 0, 0, 0));
	const days = Math.round((today - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
	const label = days <= 0 ? t("today", at) : days === 1 ? t("yesterday", at) : t("before", at);
	return { label, dateTime: new Date(at).toISOString() };
}

/** A message: the reader's own at the end; anyone else's, Pi's too, at the start under their name. */
function Said({ item }: { readonly item: Item }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const time = useTime(item.at);
	const by = item.from?.by;
	const own = by === undefined || (by.kind === "person" && (me?.kind !== "person" || me.person === by.person));
	return (
		<Message.Root
			align={own ? "end" : "start"}
			aria-label={own ? t("you") : undefined}
			aria-roledescription={t("messageRole")}
			data-acp-row="user"
			time={time.label}
		>
			<Message.Bubble className={styles.bubble}>
				{own ? null : (
					<SenderLine
						sender={
							by?.kind === "person"
								? { kind: "person", name: item.from?.name }
								: { kind: "agent", title: item.from?.name }
						}
					/>
				)}
				<Message.Text className={styles.said} showLessLabel={t("showLess")} showMoreLabel={t("showMore")}>
					<p>{item.text}</p>
				</Message.Text>
				<Message.Info>
					{own ? <Message.Status /> : null}
					<Message.Time dateTime={time.dateTime} />
				</Message.Info>
			</Message.Bubble>
		</Message.Root>
	);
}

function Answer({ item, quote }: { readonly item: Item; readonly quote: QuoteAnswer | undefined }) {
	const { t } = useMessages(messages);
	const time = useTime(item.at);
	const key = `geminixiang.acp/${item.seq}`;
	const doQuote = quote === undefined ? null : () => quote(key, item.text);
	return (
		<article className={styles.answer} data-acp-row="agent">
			<Markdown text={item.text} />
			{item.status === "running" ? null : (
				<AnswerFoot
					answer={{ key, markdown: item.text }}
					arrived={false}
					BuiltIn={PlainFoot}
					copy={
						<Tip label={t("copyAnswer")}>
							<CopyButton
								aria-label={t("copyAnswer")}
								copiedLabel={t("copied")}
								onMouseDown={keepFocus}
								onPointerDown={keepFocus}
								value={item.text}
							/>
						</Tip>
					}
					quote={doQuote}
					quoteButton={
						doQuote === null ? null : (
							<Tip label={t("quote")}>
								<IconButton
									aria-label={t("quote")}
									data-acp-quote=""
									onClick={doQuote}
									onMouseDown={keepFocus}
									onPointerDown={keepFocus}
								>
									<ReplyIcon />
								</IconButton>
							</Tip>
						)
					}
					time={time}
					timeNode={
						<time className={styles.answerTime} dateTime={time.dateTime}>
							{time.label}
						</time>
					}
				/>
			)}
		</article>
	);
}

/** The pieces in a line, for a Pi Roam whose own foot asks for the built-in one. */
function PlainFoot({ copy, quoteButton, timeNode }: AnswerFootProps) {
	return (
		<div className={styles.foot}>
			{copy}
			{quoteButton}
			{timeNode}
		</div>
	);
}

/** Copy and Quote leave the focus in the field: on a phone the keyboard stays as it is. */
const keepFocus = (event: SyntheticEvent) => event.preventDefault();

function Tip({ label, children }: { readonly label: string; readonly children: ReactElement }) {
	const narrow = useNarrowViewport();
	return (
		<Tooltip.Root disabled={narrow}>
			<Tooltip.Trigger render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

const TOOL_ICONS = {
	read: DescriptionIcon,
	edit: EditIcon,
	run: TerminalIcon,
	search: SearchIcon,
	other: BuildIcon,
} satisfies Record<ToolKind, unknown>;

/**
 * The steps between two texts as one line: the newest while they go on (`going`), a summary after; pressed, all of them
 * show below it. Before a first step the line says the agent is at work (`waiting`).
 */
export const RunRow = memo(function RunRow({
	steps,
	going,
	waiting,
}: {
	readonly steps: readonly Item[];
	readonly going: boolean;
	readonly waiting: string;
}) {
	const { t } = useMessages(messages);
	const [watched, setWatched] = useState(going);
	if (going && !watched) setWatched(true);
	const failed = steps.filter(({ status }) => status === "failed").length;
	const calls = callsOf(steps);
	const thought = going ? steps.findLast(({ kind }) => kind === "thought") : undefined;
	const line = (
		<>
			{going ? (
				<span className={styles.working}>
					<WorkingMark working />
				</span>
			) : null}
			<Ticker.Viewport>
				{steps.map((step) => (
					<Ticker.Item
						key={step.seq}
						semantic={step.status === "failed" ? "negative" : "neutral"}
						value={String(step.seq)}
					>
						<StepWords step={step} />
					</Ticker.Item>
				))}
				{going && steps.length === 0 ? (
					<Ticker.Item key="waiting" value="waiting">
						<BuildIcon />
						{waiting}
					</Ticker.Item>
				) : null}
				{going ? null : (
					<Ticker.Item key="done" value="done">
						{calls.length === 0
							? t("thought")
							: t(
									"joined",
									calls.map(([tool, count], at) => t("did", tool, count, at === 0)),
								)}
						<span className={styles.extra}>{t("steps", steps.length)}</span>
						{failed === 0 ? null : (
							<span className={styles.extra} data-semantic="negative">
								{t("failures", failed)}
							</span>
						)}
					</Ticker.Item>
				)}
			</Ticker.Viewport>
			<Ticker.End aria-hidden>
				{going ? <Elapsed from={steps[0]?.at} /> : null}
				{steps.length === 0 ? null : <ExpandMoreIcon className={styles.fold} />}
			</Ticker.End>
		</>
	);
	return (
		<Collapsible.Root className={styles.run} data-acp-row="run">
			<Ticker.Root active={going} live={watched}>
				{steps.length === 0 ? (
					<Ticker.Line className={styles.line}>{line}</Ticker.Line>
				) : (
					<Ticker.Line className={styles.line} render={(props) => <Collapsible.Trigger {...props} />}>
						{line}
					</Ticker.Line>
				)}
				{thought === undefined ? null : <Ticker.Detail>{thought.text.trim()}</Ticker.Detail>}
			</Ticker.Root>
			<Collapsible.Panel>
				<ol className={styles.steps}>
					{steps.map((step) => (
						<li data-status={step.status} key={step.seq}>
							<span className={styles.stepHead}>
								<StepWords step={step} />
							</span>
							{step.changes.map((change) => (
								<Change change={change} key={change.path} />
							))}
							{step.text === "" ? null : step.kind === "thought" ? (
								<p className={styles.thinking}>{step.text.trim()}</p>
							) : (
								<pre className={styles.detail}>{step.text}</pre>
							)}
						</li>
					))}
				</ol>
			</Collapsible.Panel>
		</Collapsible.Root>
	);
});

function StepWords({ step }: { readonly step: Item }) {
	const { t } = useMessages(messages);
	const Icon = step.kind === "thought" ? AutoAwesomeIcon : TOOL_ICONS[step.tool ?? "other"];
	return (
		<>
			<Icon />
			<span>{step.kind === "tool" ? step.title : step.status === "running" ? t("thinking") : t("thought")}</span>
		</>
	);
}

function Elapsed({ from }: { readonly from: number | undefined }) {
	const { t } = useMessages(messages);
	const [came] = useState(() => Date.now());
	const [now, setNow] = useState(came);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	return <span>{t("elapsed", Math.max(0, Math.floor((now - (from ?? came)) / 1000)))}</span>;
}

/** What changed in a file: the lines taken out, then the ones put in, those both share left out. */
export function Change({ change }: { readonly change: FileChange }) {
	const { removed, added } = useMemo(() => differing(change), [change]);
	return (
		<figure className={styles.change}>
			<figcaption>{change.path}</figcaption>
			<pre>
				{removed.map((line, at) => (
					<del key={`-${at}`}>{line}</del>
				))}
				{added.map((line, at) => (
					<ins key={`+${at}`}>{line}</ins>
				))}
			</pre>
		</figure>
	);
}

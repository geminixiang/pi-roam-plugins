// A coding agent's session on the page: Pi Roam's own column, dock and composer, with the agent's transcript between.
// The finished rows come from the stored list, the ones under way from `live`; both are one list by `seq`.
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, CopyButton } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Composer, TranscriptColumn, TranscriptDock, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { AGENT_TITLES } from "./agents.ts";
import type { AcpSessionKind, Ask, FileChange, Item } from "./contract.ts";
import { differing } from "./differing.ts";
import { messages } from "./messages.ts";
import { OptionPickers } from "./option-pickers.tsx";
import styles from "./session-view.module.css";

export const SESSION_READ = ["agent", "folder", "items", "live"] as const;

/** Nothing of a Pi session's composer belongs here: no attachments, mentions or commands of Pi's agent. */
const NO_PARTS = [] as const;

export function SessionScreen({ held, workspace, thing }: ThingViewProps<typeof AcpSessionKind, typeof SESSION_READ>) {
	const { agent, folder, items, live } = held.data;
	const operate = held.can.operate;
	const { t } = useMessages(messages);
	const action = useAction(held);
	const name = AGENT_TITLES[agent];
	const rows = useMemo(() => {
		const known = new Set(live.items.map(({ seq }) => seq));
		return [...items.rows.filter(({ seq }) => !known.has(seq)).toReversed(), ...live.items];
	}, [items.rows, live.items]);
	const busy = live.state !== "resting";
	const scroller = useStickToEnd(rows, live.asks);

	// The agent's settings show once it runs: opening a session one may operate starts it, once.
	const woken = useRef(false);
	// oxlint-disable-next-line typescript/unbound-method -- `useAction` gives one bound function for the hold's life.
	const { run } = action;
	useEffect(() => {
		if (woken.current || operate === undefined || live.options.length > 0 || live.state !== "resting") return;
		woken.current = true;
		void run((ctx) => operate.wake(ctx));
	}, [operate, live.options.length, live.state, run]);

	const footer = useMemo(
		() => (
			<OptionPickers
				folder={folder}
				options={live.options}
				pick={
					operate === undefined
						? undefined
						: (option, value) => run((ctx) => operate.setOption({ option, value }, ctx))
				}
			/>
		),
		[folder, live.options, operate, run],
	);

	return (
		<div className={styles.screen} data-acp-session={live.state}>
			<div className={styles.scroller} ref={scroller}>
				<TranscriptColumn>
					<div className={styles.rows}>
						{items.moreAfter ? (
							<Button hierarchy="tertiary" onClick={() => action.run(async (ctx) => held.can.read?.more(ctx))}>
								{t("earlier")}
							</Button>
						) : null}
						{rows.length === 0 && !busy ? <p className={styles.empty}>{t("empty", name)}</p> : null}
						{rows.map((item) => (
							<Row item={item} key={item.seq} />
						))}
						{busy && live.asks.length === 0 ? (
							<output className={styles.quiet}>
								<WorkingMark working /> {live.state === "starting" ? t("starting", name) : t("working")}
							</output>
						) : null}
						{live.asks.map((ask) => (
							<AskCard
								answer={
									operate === undefined
										? undefined
										: (answer) => action.run((ctx) => operate.answer({ ask: ask.id, answer }, ctx))
								}
								ask={ask}
								key={ask.id}
								pending={action.pending}
							/>
						))}
					</div>
				</TranscriptColumn>
			</div>
			{operate === undefined ? null : (
				<TranscriptDock>
					<ErrorLine text={action.error} />
					<Composer
						draft={`geminixiang.acp/${thing}`}
						footer={footer}
						placeholder={t("placeholder", name)}
						send={(parts, _how, ctx) =>
							operate.send({ text: parts.filter((part) => typeof part === "string").join("") }, ctx)
						}
						slots={NO_PARTS}
						stop={busy ? (ctx) => operate.stop(ctx) : undefined}
						where={{ workspace }}
					/>
				</TranscriptDock>
			)}
		</div>
	);
}

const Row = memo(function Row({ item }: { readonly item: Item }) {
	const { t } = useMessages(messages);
	switch (item.kind) {
		case "user":
			return (
				<div className={styles.user} data-acp-row="user">
					{item.text}
				</div>
			);
		case "agent":
			return (
				<div className={styles.answer} data-acp-row="agent">
					<Markdown text={item.text} />
					{item.status === "running" ? null : <Foot item={item} />}
				</div>
			);
		case "thought":
			return (
				<details className={styles.step} data-acp-row="thought">
					<summary>{t("thought")}</summary>
					<div className={styles.detail}>{item.text}</div>
				</details>
			);
		case "error":
			return <ErrorLine text={item.text} />;
		case "tool":
			return (
				<details
					className={styles.step}
					data-acp-row="tool"
					data-status={item.status}
					open={item.changes.length > 0}
				>
					<summary>{item.title}</summary>
					{item.changes.map((change) => (
						<Change change={change} key={change.path} />
					))}
					{item.text === "" ? null : <pre className={styles.detail}>{item.text}</pre>}
				</details>
			);
	}
});

function Foot({ item }: { readonly item: Item }) {
	const date = new Date(item.at);
	return (
		<div className={styles.foot}>
			<CopyButton hierarchy="tertiary" value={item.text} />
			<time dateTime={date.toISOString()}>
				{date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
			</time>
		</div>
	);
}

/** What changed in a file: the lines taken out, then the ones put in, those both share left out. */
function Change({ change }: { readonly change: FileChange }) {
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

function AskCard({
	ask,
	answer,
	pending,
}: {
	readonly ask: Ask;
	readonly answer: ((id: string) => void) | undefined;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<section aria-label={t("wantsTo")} className={styles.ask} data-acp-ask={ask.id}>
			<strong>{t("wantsTo")}</strong>
			<span>{ask.title}</span>
			{ask.detail === "" || ask.detail === ask.title ? null : <pre className={styles.detail}>{ask.detail}</pre>}
			{ask.changes.map((change) => (
				<Change change={change} key={change.path} />
			))}
			<div className={styles.answers}>
				{ask.answers.map(({ id, name, allows }) => (
					<Button
						disabled={answer === undefined}
						hierarchy={allows ? "primary" : "secondary"}
						key={id}
						onClick={() => answer?.(id)}
						pending={pending}
					>
						{name}
					</Button>
				))}
			</div>
		</section>
	);
}

/** Keeps the end in sight while it was in sight; a reader who scrolled up stays where they read. */
function useStickToEnd(rows: readonly Item[], asks: readonly Ask[]) {
	const scroller = useRef<HTMLDivElement>(null);
	const atEnd = useRef(true);
	useEffect(() => {
		const element = scroller.current;
		if (element === null) return;
		const look = () => {
			atEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
		};
		element.addEventListener("scroll", look, { passive: true });
		return () => element.removeEventListener("scroll", look);
	}, []);
	useLayoutEffect(() => {
		const element = scroller.current;
		if (element !== null && atEnd.current) element.scrollTop = element.scrollHeight;
		// oxlint-disable-next-line react/exhaustive-effect-dependencies -- runs when what is shown grows, not for its value.
	}, [rows, asks]);
	return scroller;
}

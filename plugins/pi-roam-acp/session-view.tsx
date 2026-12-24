// A coding agent's session on the page: Pi Roam's own column, dock and composer, with the agent's transcript between.
// The finished rows come from the stored list, the ones under way from `live`; both are one list by `seq`.
import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	Composer,
	type ComposerHandle,
	TranscriptColumn,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { AGENT_TITLES } from "./agents.ts";
import type { AcpSessionKind, Ask, Item } from "./contract.ts";
import { Figures } from "./figures.tsx";
import { isStep, rowsOf } from "./groups.ts";
import { messages } from "./messages.ts";
import { OptionPickers } from "./option-pickers.tsx";
import { Change, ItemRow, type QuoteAnswer, RunRow } from "./rows.tsx";
import styles from "./session-view.module.css";

export const SESSION_READ = ["agent", "folder", "items", "live"] as const;

/** Nothing of a Pi session's composer belongs here: no attachments, mentions or commands of Pi's agent. */
const NO_PARTS = [] as const;
const NO_STEPS: readonly Item[] = [];

export function SessionScreen({ held, workspace, thing }: ThingViewProps<typeof AcpSessionKind, typeof SESSION_READ>) {
	const { agent, folder, items, live } = held.data;
	const operate = held.can.operate;
	const { t } = useMessages(messages);
	const action = useAction(held);
	const name = AGENT_TITLES[agent];
	const shown = useMemo(() => {
		const known = new Set(live.items.map(({ seq }) => seq));
		return [...items.rows.filter(({ seq }) => !known.has(seq)).toReversed(), ...live.items];
	}, [items.rows, live.items]);
	const rows = useMemo(() => rowsOf(shown), [shown]);
	const busy = live.state !== "resting";
	const composer = useRef<ComposerHandle>(null);
	const quote = useCallback<QuoteAnswer>(
		(key, markdown) => composer.current?.quote({ kind: "answer", key, markdown }),
		[],
	);
	const last = shown.at(-1);
	// At work with no step or answer being written: a line of its own says so.
	const waits = busy && live.asks.length === 0 && (last === undefined || !(isStep(last) || last.status === "running"));
	const scroller = useStickToEnd(shown, live.asks);

	// The agent's settings show once it runs: opening a session one may operate starts it, once.
	const woken = useRef(false);
	// oxlint-disable-next-line typescript/unbound-method -- `useAction` gives one bound function for the hold's life.
	const { run } = action;
	useEffect(() => {
		if (woken.current || operate === undefined || live.options.length > 0 || live.state !== "resting") return;
		woken.current = true;
		void run((ctx) => operate.wake(ctx));
	}, [operate, live.options.length, live.state, run]);

	const { usage, options } = live;
	const footer = useMemo(
		() => (
			<>
				<OptionPickers
					folder={folder}
					options={options}
					pick={
						operate === undefined
							? undefined
							: (option, value) => run((ctx) => operate.setOption({ option, value }, ctx))
					}
				/>
				<Figures usage={usage} />
			</>
		),
		[folder, options, usage, operate, run],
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
						{shown.length === 0 && !busy ? <p className={styles.empty}>{t("empty", name)}</p> : null}
						{rows.map((row, at) =>
							row.kind === "one" ? (
								<ItemRow item={row.item} key={row.item.seq} quote={operate === undefined ? undefined : quote} />
							) : (
								<RunRow
									going={busy && at === rows.length - 1}
									key={row.steps[0]?.seq}
									steps={row.steps}
									waiting=""
								/>
							),
						)}
						{waits ? (
							<RunRow
								going
								key={`after-${last?.seq ?? ""}`}
								steps={NO_STEPS}
								waiting={live.state === "starting" ? t("starting", name) : t("working")}
							/>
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
						ref={composer}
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

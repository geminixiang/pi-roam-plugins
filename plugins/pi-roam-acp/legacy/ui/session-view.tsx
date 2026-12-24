import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	Composer,
	type ComposerHandle,
	TranscriptColumn,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { AGENT_TITLES } from "../../acp/agents.ts";
import type { AcpSessionKind, Ask, Item } from "../../contract.ts";
import { Figures } from "./usage-figures.tsx";
import { isStep, rowsOf } from "./transcript-groups.ts";
import { messages } from "../../i18n/messages.ts";
import { OptionPickers } from "./option-pickers.tsx";
import { ItemRow, type QuoteAnswer, RunRow } from "./transcript-rows.tsx";
import { Change } from "../../ui/file-change.tsx";
import styles from "./session-view.module.css";

export const SESSION_READ = ["agent", "folder", "items", "live"] as const;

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

	const waits = busy && live.asks.length === 0 && (last === undefined || !(isStep(last) || last.status === "running"));
	const scroller = useStickToEnd(shown, live.asks);

	const woken = useRef<string | undefined>(undefined);

	useEffect(() => {
		if (woken.current === thing || operate === undefined || live.options.length > 0 || live.state !== "resting")
			return;
		woken.current = thing;
		void action.run((ctx) => operate.wake(ctx));
	}, [action, thing, operate, live.options.length, live.state]);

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
							: (option, value) => action.run((ctx) => operate.setOption({ option, value }, ctx))
					}
				/>
				<Figures usage={usage} />
			</>
		),
		[action, folder, options, usage, operate],
	);

	return (
		<div className={styles.screen} data-acp-session={live.state}>
			<div className={styles.scroller} ref={scroller}>
				<TranscriptColumn>
					<div className={styles.rows}>
						{items.moreAfter ? (
							<Button
								disabled={action.pending}
								hierarchy="tertiary"
								onClick={() => action.run(async (ctx) => held.can.read?.more(ctx))}
							>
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
			{ask.changes.map((change, index) => (
				<Change change={change} key={`${change.path}-${index}`} />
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
		if (element !== null && atEnd.current && (rows.length > 0 || asks.length > 0))
			element.scrollTop = element.scrollHeight;
	}, [rows, asks]);
	return scroller;
}

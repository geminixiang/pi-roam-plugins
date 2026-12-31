import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Collapsible, CopyButton, Message, Ticker, Tooltip } from "@earendil-works/elanor-react";
import {
	AutoAwesomeIcon,
	BuildIcon,
	DescriptionIcon,
	EditIcon,
	ErrorLine,
	ExpandMoreIcon,
	SearchIcon,
	TerminalIcon,
	useMe,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { AnswerFoot, type AnswerFootProps, SenderLine } from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useState, type ReactElement, type SyntheticEvent } from "react";
import type { Item, ToolKind } from "../../contract.ts";
import { messages } from "../../i18n/messages.ts";
import { Change } from "../../ui/file-change.tsx";
import styles from "./session-view.module.css";
import { callsOf } from "./transcript-groups.ts";

export const ItemRow = memo(function ItemRow({ item }: { readonly item: Item }) {
	switch (item.kind) {
		case "user":
			return <Said item={item} />;
		case "agent":
			return <Answer item={item} />;
		case "error":
			return <ErrorLine text={item.text} />;
		default:
			return null;
	}
});

function useTime(at: number): { readonly label: string; readonly dateTime: string } {
	const { t } = useMessages(messages);
	const [today] = useState(() => new Date().setHours(0, 0, 0, 0));
	const days = Math.round((today - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
	const label = days <= 0 ? t("today", at) : days === 1 ? t("yesterday", at) : t("before", at);
	return { label, dateTime: new Date(at).toISOString() };
}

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

function Answer({ item }: { readonly item: Item }) {
	const { t } = useMessages(messages);
	const time = useTime(item.at);
	const key = `geminixiang.acp/${item.seq}`;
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
					quote={null}
					quoteButton={null}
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

function PlainFoot({ copy, quoteButton, timeNode }: AnswerFootProps) {
	return (
		<div className={styles.foot}>
			{copy}
			{quoteButton}
			{timeNode}
		</div>
	);
}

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

export const RunRow = memo(function RunRow({ steps }: { readonly steps: readonly Item[] }) {
	const { t } = useMessages(messages);
	const failed = steps.filter(({ status }) => status === "failed").length;
	const calls = callsOf(steps);
	return (
		<Collapsible.Root className={styles.run} data-acp-row="run">
			<Ticker.Root active={false} live={false}>
				<Ticker.Line className={styles.line} render={(props) => <Collapsible.Trigger {...props} />}>
					<Ticker.Viewport>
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
					</Ticker.Viewport>
					<Ticker.End aria-hidden>
						<ExpandMoreIcon className={styles.fold} />
					</Ticker.End>
				</Ticker.Line>
			</Ticker.Root>
			<Collapsible.Panel>
				<ol className={styles.steps}>
					{steps.map((step) => (
						<li data-status={step.status} key={step.seq}>
							<span className={styles.stepHead}>
								<StepWords step={step} />
							</span>
							{step.changes.map((change, index) => (
								<Change change={change} key={`${change.path}-${index}`} />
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

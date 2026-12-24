// The coding agents under a new session's composer: which are there, and which can be added. A press on one that is there
// lists its models to pick from; on another, adds it and comes back here.
import { Tooltip } from "@earendil-works/elanor-react";
import { mayMake } from "@earendil-works/pi-roam/v1";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { AddIcon, AddThing, CheckIcon, useMessages, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useCommandMenuInput, useOpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { CodingAgentKind } from "./agent-contract.ts";
import { askFor, useAdded } from "./agent-pages.tsx";
import { AGENT_NAMES, AGENT_TITLES } from "./agents.ts";
import type { AgentName } from "./contract.ts";
import { messages } from "./messages.ts";
import { ModePicker } from "./mode-picker.tsx";
import styles from "./start-agents.module.css";

/** Whose mark stands for each agent: its maker's, as the model providers have it. */
const MAKERS: Readonly<Record<AgentName, string>> = {
	claude: "anthropic",
	codex: "openai-codex",
	antigravity: "google",
};

/** The providers plugin's Change model…: the start screen handles it with its own choice. */
const CHANGE_MODEL = "pi.providers.change-model";

const NO_READ = [] as const;

export function StartAgents({ where }: ComposerButtonProps) {
	return where.session === undefined ? <Agents where={where} /> : null;
}

function Agents({ where: { workspace } }: Pick<ComposerButtonProps, "where">) {
	const { t } = useMessages(messages);
	const added = useAdded(workspace);
	const place = useWorkspace(workspace, NO_READ);
	const makes = useWatch(place.kind === "ready" ? place.held.can.present?.makes : undefined);
	const mayAdd = makes !== undefined && mayMake(makes, CodingAgentKind);
	const openMenu = useOpenCommandMenu();
	const [adding, setAdding] = useState(false);
	// Nothing until it is known: a mark never turns from missing to there before the reader.
	if (added === undefined) return null;
	const choose = (agent: AgentName, from: Element) => {
		const handled = commandsAt(from).find(({ command }) => command === CHANGE_MODEL);
		const result = handled?.handler.run(undefined);
		if (typeof result !== "object" || !("page" in result)) return;
		const title = AGENT_TITLES[agent];
		openMenu?.({ title: t("models"), page: <Searched words={title}>{result.page}</Searched> });
	};
	return (
		<>
			<fieldset aria-label={t("agents")} className={styles.agents}>
				{AGENT_NAMES.filter((agent) => mayAdd || added.some((one) => one.agent === agent)).map((agent) => {
					const things = added.filter((one) => one.agent === agent);
					const there = things.length > 0;
					// Of two of one agent, each has its mode in its Settings: a pill can't tell them apart.
					const only = things.length === 1 ? things[0] : undefined;
					const words = t(there ? "useAgent" : "addAgent", AGENT_TITLES[agent]);
					return (
						<span className={styles.pill} data-added={there ? "" : undefined} key={agent}>
							<Tooltip.Root>
								<Tooltip.Trigger
									render={
										<button
											aria-label={words}
											className={styles.agent}
											data-acp-agent={agent}
											data-added={there ? "" : undefined}
											onClick={(event) => {
												if (there) return choose(agent, event.currentTarget);
												askFor(agent);
												setAdding(true);
											}}
											type="button"
										>
											<ProviderMark
												kind={builtInKindOf(MAKERS[agent])?.name ?? CodingAgentKind.name}
												size="1rem"
											/>
											{AGENT_TITLES[agent]}
											{there ? <CheckIcon className={styles.state} /> : <AddIcon className={styles.state} />}
										</button>
									}
								/>
								<Tooltip.Portal>
									<Tooltip.Positioner>
										<Tooltip.Popup>{words}</Tooltip.Popup>
									</Tooltip.Positioner>
								</Tooltip.Portal>
							</Tooltip.Root>
							{only === undefined ? null : (
								<ModePicker arrow className={styles.mode} thing={only.thing} workspace={workspace} />
							)}
						</span>
					);
				})}
			</fieldset>
			{adding ? (
				<AddThing
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					start={{ kind: CodingAgentKind.name }}
					workspace={workspace}
				/>
			) : null}
		</>
	);
}

/** A menu page that opens with `words` typed already. */
function Searched({ words, children }: { readonly words: string; readonly children: ReactNode }) {
	const { setQuery } = useCommandMenuInput();
	const typed = useRef(false);
	useLayoutEffect(() => {
		if (typed.current) return;
		typed.current = true;
		setQuery(words);
	}, [setQuery, words]);
	return children;
}

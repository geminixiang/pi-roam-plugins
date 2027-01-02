import { Tooltip } from "@earendil-works/elanor-react";
import { mayMake, type KindName, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import {
	AddIcon,
	AddThing,
	CheckIcon,
	useMessages,
	useThings,
	useThing,
	useNarrowViewport,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useCommandMenuInput, useOpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { CodingAgentKind } from "../contract.ts";
import { askFor, useAdded } from "./agent-settings.tsx";
import { AGENT_NAMES, AGENT_TITLES } from "../../acp/agents.ts";
import type { AgentName } from "../../acp/types.ts";
import { messages } from "../../i18n/messages.ts";
import { CustomAgentKind, type CustomAgentId } from "../custom.ts";
import { useCustomAccess } from "./custom-settings.tsx";
import { ModePicker, CustomModePicker } from "./mode-picker.tsx";
import styles from "./start-agents.module.css";

const MAKERS: Readonly<Record<AgentName, string>> = {
	claude: "anthropic",
	codex: "openai-codex",
	antigravity: "google",
};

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
	const narrow = useNarrowViewport();
	const [adding, setAdding] = useState<KindName>();
	const allowed = useCustomAccess(workspace);
	const custom = useThings(workspace, { kind: CustomAgentKind });
	const mayAddCustom = allowed && makes !== undefined && mayMake(makes, CustomAgentKind);

	if (added === undefined) return null;
	const choose = (title: string, from: Element) => {
		const handled = commandsAt(from).find(({ command }) => command === CHANGE_MODEL);
		const result = handled?.handler.run(undefined);
		if (result === null || typeof result !== "object" || !("page" in result)) return;
		openMenu?.({ title: t("models"), page: <Searched words={title}>{result.page}</Searched> });
	};
	return (
		<>
			<fieldset aria-label={t("agents")} className={styles.agents}>
				{AGENT_NAMES.filter((agent) => mayAdd || added.some((one) => one.agent === agent)).map((agent) => {
					const things = added.filter((one) => one.agent === agent);
					const there = things.length > 0;
					const only = things.length === 1 ? things[0] : undefined;
					const words = t(there ? "useAgent" : "addAgent", AGENT_TITLES[agent]);
					return (
						<span className={styles.pill} data-added={there ? "" : undefined} key={agent}>
							<Tooltip.Root disabled={narrow}>
								<Tooltip.Trigger
									render={
										<button
											aria-label={words}
											className={styles.agent}
											data-acp-agent={agent}
											data-added={there ? "" : undefined}
											onClick={(event) => {
												if (there) return choose(AGENT_TITLES[agent], event.currentTarget);
												askFor(agent);
												setAdding(CodingAgentKind.name);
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
				{allowed && custom.kind === "ready"
					? custom.rows.map(({ thing }) => (
							<CustomPill key={thing} workspace={workspace} thing={thing as CustomAgentId} choose={choose} />
						))
					: null}
				{mayAddCustom ? (
					<button
						type="button"
						className={styles.agent}
						data-acp-agent="custom"
						title={t("customAdd")}
						aria-label={t("customAdd")}
						onClick={() => setAdding(CustomAgentKind.name)}
					>
						<AddIcon className={styles.state} />
						{t("customKind")}
					</button>
				) : null}
			</fieldset>
			{adding ? (
				<AddThing
					onAdded={() => setAdding(undefined)}
					onClose={() => setAdding(undefined)}
					start={{ kind: adding }}
					workspace={workspace}
				/>
			) : null}
		</>
	);
}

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

const LABEL = ["label"] as const;
function CustomPill({
	workspace,
	thing,
	choose,
}: {
	workspace: WorkspaceId;
	thing: CustomAgentId;
	choose: (label: string, from: Element) => void;
}) {
	const { t } = useMessages(messages);
	const agent = useThing(CustomAgentKind, workspace, thing, LABEL);
	if (agent.kind !== "ready") return null;
	const { label } = agent.held.data;
	return (
		<span className={styles.pill} data-added="" data-acp-custom="">
			<button
				type="button"
				className={styles.agent}
				data-added=""
				aria-label={t("useAgent", label)}
				title={t("useAgent", label)}
				onClick={(event) => choose(label, event.currentTarget)}
			>
				{label}
				<CheckIcon className={styles.state} />
			</button>
			<CustomModePicker arrow className={styles.mode} workspace={workspace} thing={thing} />
		</span>
	);
}

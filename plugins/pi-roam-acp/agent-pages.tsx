// Adding a coding agent to the model picker, and its Settings: its mode, its models.
import { SegmentedControl } from "@earendil-works/elanor-react";
import type { InputOf, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ErrorLine,
	homePath,
	type MakeProps,
	PickRow,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useHeldEach,
	useMakeState,
	useMessages,
	useThings,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ModelsRefreshedRow, ModelsRow } from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect, useMemo, useState } from "react";
import { type CodingAgentId, CodingAgentKind } from "./agent-contract.ts";
import { AGENT_NAMES, AGENT_TITLES, COMMANDS } from "./agents.ts";
import type { AgentName } from "./contract.ts";
import { messages } from "./messages.ts";
import { useModeName } from "./mode-picker.tsx";

const AGENT = ["agent"] as const;
const NONE: readonly AgentName[] = [];

export type AddedAgent = { readonly thing: CodingAgentId; readonly agent: AgentName };

/** The agents added already that this place sees; `undefined` until that is known. */
export function useAdded(workspace: WorkspaceId): readonly AddedAgent[] | undefined {
	const list = useThings(workspace, { kind: CodingAgentKind });
	const rows = list.kind === "ready" ? list.rows : undefined;
	const params = useMemo(() => (rows ?? []).map(({ thing }) => ({ workspace, thing })), [rows, workspace]);
	const holds = useHeldEach(CodingAgentKind.contract, params, AGENT);
	if (rows === undefined || holds.some(({ kind }) => kind === "loading")) return undefined;
	return holds.flatMap((hold, at) => {
		const row = rows[at];
		if (hold.kind !== "ready" || row === undefined) return [];
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- listed as a thing of this kind.
		return [{ thing: row.thing as unknown as CodingAgentId, agent: hold.held.data.agent }];
	});
}

/** The agent a person pressed to add, for the form that opens next. */
let asked: AgentName | undefined;
export const askFor = (agent: AgentName): void => {
	asked = agent;
};

export function AgentMake({ workspace, onState, blocked }: MakeProps<InputOf<typeof CodingAgentKind>>) {
	const { t } = useMessages(messages);
	const there = useAdded(workspace);
	const added = useMemo(() => there?.map((one) => one.agent) ?? NONE, [there]);
	const [picked, setPicked] = useState(asked);
	useEffect(() => {
		asked = undefined;
	}, []);
	// Until the person picks, one that isn't there yet.
	const agent = picked ?? AGENT_NAMES.find((name) => !added.includes(name)) ?? "claude";
	const again = added.filter((name) => name === agent).length;
	const title = AGENT_TITLES[agent];
	const name = again === 0 ? title : `${title} ${again + 1}`;
	useMakeState(onState, () => ({ kind: "ready", name, input: { agent } }), [agent, name]);
	return (
		<div inert={blocked}>
			<RowNote>{t("makeIntro")}</RowNote>
			<RowList>
				<ValueRow
					control={
						<SegmentedControl.Root
							aria-label={t("agent")}
							onValueChange={([next]) => {
								const one = AGENT_NAMES.find((known) => known === next);
								if (one !== undefined) setPicked(one);
							}}
							value={[agent]}
						>
							{AGENT_NAMES.map((one) => (
								<SegmentedControl.Item key={one} value={one}>
									{AGENT_TITLES[one]}
									{added.includes(one) ? " ✓" : ""}
								</SegmentedControl.Item>
							))}
						</SegmentedControl.Root>
					}
					label={t("agent")}
				/>
			</RowList>
			<RowNote>
				<output data-acp-make={blocked ? "working" : again > 0 ? "again" : "new"}>
					{blocked ? t("adding", title) : again > 0 ? t("addedAlready", title) : t("needs", COMMANDS[agent])}
				</output>
			</RowNote>
		</div>
	);
}

const START = homePath([], CodingApp);

export const AGENT_SETTINGS_READ = ["agent", "mode", "modes", "models", "modelsRefreshedAt"] as const;

export function AgentSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof CodingAgentKind, typeof AGENT_SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { agent, mode, modes, models, modelsRefreshedAt } = held.data;
	const nameOf = useModeName();
	const configure = readOnly ? undefined : held.can.configure;
	const manage = readOnly ? undefined : held.can.manage;
	return (
		<>
			<RowNote>
				<span data-acp-ready="">{t("readyToUse", AGENT_TITLES[agent])}</span>
			</RowNote>
			<RowList>
				<ActionRow href={START} label={t("startChat")} />
				{modes.length === 0 ? null : (
					<PickRow
						label={t("mode")}
						onPick={configure && ((next) => action.run((ctx) => configure.setMode({ mode: next }, ctx)))}
						options={modes.map((one) => ({ value: one.value, label: nameOf(one) }))}
						presentation="dropdown"
						value={mode}
					/>
				)}
				<ModelsRow models={models.rows} providerName={AGENT_TITLES[agent]} />
				<ModelsRefreshedRow
					refreshedAt={modelsRefreshedAt}
					{...(manage === undefined
						? {}
						: {
								refresh: {
									run: () => void action.run((ctx) => manage.refreshModels({}, ctx)),
									pending: action.pending,
								},
							})}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}

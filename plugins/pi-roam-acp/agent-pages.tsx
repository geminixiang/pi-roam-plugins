// Adding a coding agent to the model picker, and its Settings: its mode, its models.
import { SegmentedControl } from "@earendil-works/elanor-react";
import type { InputOf } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type MakeProps,
	PickRow,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ModelsRefreshedRow, ModelsRow } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import type { CodingAgentKind } from "./agent-contract.ts";
import { AGENT_NAMES, AGENT_TITLES } from "./agents.ts";
import type { AgentName } from "./contract.ts";
import { messages } from "./messages.ts";

export function AgentMake({ onState, blocked }: MakeProps<InputOf<typeof CodingAgentKind>>) {
	const { t } = useMessages(messages);
	const [agent, setAgent] = useState<AgentName>("claude");
	useMakeState(onState, () => ({ kind: "ready", name: AGENT_TITLES[agent], input: { agent } }), [agent]);
	return (
		<div inert={blocked}>
			<RowList>
				<ValueRow
					control={
						<SegmentedControl.Root
							aria-label={t("agent")}
							onValueChange={([next]) => {
								const picked = AGENT_NAMES.find((name) => name === next);
								if (picked !== undefined) setAgent(picked);
							}}
							value={[agent]}
						>
							{AGENT_NAMES.map((name) => (
								<SegmentedControl.Item key={name} value={name}>
									{AGENT_TITLES[name]}
								</SegmentedControl.Item>
							))}
						</SegmentedControl.Root>
					}
					label={t("agent")}
				/>
			</RowList>
			<RowNote>{t("agentHint")}</RowNote>
		</div>
	);
}

export const AGENT_SETTINGS_READ = ["agent", "mode", "modes", "models", "modelsRefreshedAt"] as const;

export function AgentSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof CodingAgentKind, typeof AGENT_SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { agent, mode, modes, models, modelsRefreshedAt } = held.data;
	const configure = readOnly ? undefined : held.can.configure;
	const manage = readOnly ? undefined : held.can.manage;
	return (
		<>
			<RowList>
				{modes.length === 0 ? null : (
					<PickRow
						label={t("mode")}
						onPick={configure && ((next) => action.run((ctx) => configure.setMode({ mode: next }, ctx)))}
						options={modes.map(({ value, name }) => ({ value, label: name }))}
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

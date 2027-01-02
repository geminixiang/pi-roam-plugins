import { Field, Stack, TextArea } from "@earendil-works/elanor-react";
import { checkValue, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	ActionRow,
	ErrorLine,
	homePath,
	InputRow,
	type MakeProps,
	PickRow,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMe,
	useMessages,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { ModelsRefreshedRow, ModelsRow } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import { messages } from "../../i18n/messages.ts";
import { type CustomAgentKind, Program, programIssue } from "../custom.ts";
import { useModeName } from "./mode-picker.tsx";

export function useCustomAccess(workspace: WorkspaceId) {
	const me = useMe();
	const local = useThings(workspace, { kind: ThisDevice });
	if (!me || local.kind === "loading") return undefined;
	return me.kind === "person" && me.owner && local.kind === "ready" && local.rows.length > 0;
}

export function CustomMake({ workspace, onState, blocked }: MakeProps<Program>) {
	const { t } = useMessages(messages);
	const allowed = useCustomAccess(workspace);
	const [name, setName] = useState("");
	const [executable, setExecutable] = useState("");
	const [lines, setLines] = useState("");
	const label = name.trim();
	const command = executable.trim();
	useMakeState(onState, () => {
		if (allowed === undefined) return { kind: "waiting" };
		if (!allowed) return { kind: "missing", line: t("customOwner") };
		if (!label || !command) return { kind: "missing", line: t("customMissing") };
		const args = lines.split(/\r?\n/).filter((value) => value.length > 0);
		const input = { label, command, args };
		switch (programIssue(input)) {
			case "secret":
				return { kind: "missing", line: t("customSecret") };
			case "command":
				return { kind: "missing", line: t("customInvalidCommand") };
			case "line":
				return { kind: "missing", line: t("customInvalidLine") };
		}
		const problem = checkValue(Program, input);
		if (problem !== undefined) return { kind: "missing", line: problem };
		return { kind: "ready", name: label, input };
	}, [allowed, label, command, lines, t]);
	if (!allowed) return null;
	return (
		<div inert={blocked} data-acp-custom-make="">
			<Stack align="stretch" gap="small">
				<RowNote>{t("customIntro")}</RowNote>
				<RowList>
					<InputRow
						label={t("customLabel")}
						value={name}
						onChange={setName}
						placeholder="Gemini CLI"
						data={{ "data-acp-label": "" }}
					/>
					<InputRow
						label={t("customCommand")}
						value={executable}
						onChange={setExecutable}
						placeholder="gemini"
						data={{ "data-acp-command": "" }}
					/>
				</RowList>
				<Field.Root>
					<Field.Label>{t("customArgs")}</Field.Label>
					<TextArea
						monospace
						data-acp-args=""
						rows={2}
						spellCheck={false}
						placeholder="--acp"
						value={lines}
						onValueChange={setLines}
					/>
				</Field.Root>
				<RowNote>
					<output>{blocked ? t("adding", label) : t("customWarning")}</output>
				</RowNote>
			</Stack>
		</div>
	);
}

export const CUSTOM_SETTINGS_READ = ["label", "mode", "modes", "models", "modelsRefreshedAt"] as const;
const START = homePath([], CodingApp);
export function CustomSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof CustomAgentKind, typeof CUSTOM_SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const nameOf = useModeName();
	const { label, mode, modes, models, modelsRefreshedAt } = held.data;
	const me = useMe();
	const canEdit = !readOnly && me?.kind === "person" && me.owner;
	const configure = canEdit ? held.can.configure : undefined;
	const manage = canEdit ? held.can.manage : undefined;
	return (
		<>
			<RowNote>
				<span data-acp-ready="">{t("readyToUse", label)}</span>
			</RowNote>
			<RowList>
				<ActionRow href={START} label={t("startChat")} />
				<PickRow
					label={t("mode")}
					options={modes.map((one) => ({ value: one.value, label: nameOf(one) }))}
					value={mode}
					presentation="dropdown"
					onPick={
						configure === undefined || action.pending
							? undefined
							: (next) => action.run((ctx) => configure.setMode({ mode: next }, ctx))
					}
				/>
				<ModelsRow models={models.rows} providerName={label} />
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

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	ActionRow,
	ErrorLine,
	homePath,
	useHeld,
	useHeldEach,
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
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { messages } from "../../i18n/messages.ts";
import { CustomAgentKind, type Program } from "../custom.ts";
import { AgentDirectory, combine, selection, nextLabel, type Listing } from "../directory.ts";
import { Catalog } from "./catalog.tsx";
import { useModeName } from "./mode-picker.tsx";

export function useCustomAccess(workspace: WorkspaceId) {
	const me = useMe();
	const local = useThings(workspace, { kind: ThisDevice });
	if (!me || local.kind === "loading") return undefined;
	return me.kind === "person" && me.owner && local.kind === "ready" && local.rows.length > 0;
}

const LABEL = ["label"] as const;
function useProviderLabel(workspace: WorkspaceId, label: string | undefined) {
	const list = useThings(workspace, { kind: CustomAgentKind });
	const rows = list.kind === "ready" ? list.rows : undefined;
	const params = useMemo(() => (rows ?? []).map(({ thing }) => ({ workspace, thing })), [rows, workspace]);
	const providers = useHeldEach(CustomAgentKind.contract, params, LABEL);
	if (!label || !rows || providers.some((p) => p.kind === "loading")) return;
	return nextLabel(
		label,
		providers.flatMap((p) => (p.kind === "ready" ? [p.held.data.label] : [])),
	);
}

const EMPTY = [] as const;
export function CustomMake({ workspace, onState, blocked }: MakeProps<Program>) {
	const { t } = useMessages(messages);
	const allowed = useCustomAccess(workspace);
	const hold = useHeld(AgentDirectory, allowed ? {} : undefined, EMPTY);
	const directory = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(directory);
	type Progress = Listing | { status: "loading"; entries: Listing["entries"] };
	const load = useEffectEvent((current: NonNullable<typeof directory>, show: (listing: Progress) => void) =>
		action.overlap(async (ctx) => {
			const [installed, available] = await Promise.all([
				current.installed({}, ctx).then((entries) => {
					if (entries.length) show({ status: "loading", entries });
					return entries;
				}),
				current.browse({}, ctx),
			]);
			show(combine(installed, available));
		}),
	);
	const [result, setResult] = useState<{ directory: typeof directory; attempt: number; listing: Progress }>();
	const [attempt, retry] = useState(0);
	const [selected, select] = useState<string>();
	useEffect(() => {
		if (directory === undefined) return;
		let active = true;
		void load(directory, (listing) => {
			if (active) setResult({ directory, attempt, listing });
		});
		return () => {
			active = false;
		};
	}, [directory, attempt]);
	const listing =
		directory && result?.directory === directory && result.attempt === attempt ? result.listing : undefined;
	const entry = listing?.entries.find((one) => one.id === selected);
	const name = useProviderLabel(workspace, entry?.label);
	useMakeState(onState, () => {
		if (allowed === false) return { kind: "missing", line: t("customOwner") };
		if (!name || !entry || entry.state === "manual") return { kind: "waiting" };
		return {
			kind: "ready",
			name,
			input: selection(entry, name),
		};
	}, [allowed, entry, name, t]);
	if (!allowed) return null;
	if (hold.kind === "failed" || hold.kind === "unavailable")
		return <ErrorLine text={hold.kind === "failed" ? hold.error : (hold.why ?? t("customOwner"))} />;
	const refresh = () => {
		retry((value) => value + 1);
	};
	if (!listing)
		return action.error === undefined ? (
			<RowNote>{t("directoryLoading")}</RowNote>
		) : (
			<>
				<ErrorLine text={action.error} />
				<ActionRow label={t("directoryRetry")} onChoose={refresh} />
			</>
		);
	return (
		<div inert={blocked} data-acp-custom-make="">
			{listing.status === "loading" ? (
				<RowNote>{t("directorySync")}</RowNote>
			) : listing.status !== "current" ? (
				<>
					<RowNote>{t(listing.status === "cached" ? "directoryCached" : "directoryOffline")}</RowNote>
					<ActionRow label={t("directoryRetry")} onChoose={refresh} />
				</>
			) : null}
			{entry && name && name !== entry.label ? <RowNote>{t("addedAlready", entry.label)}</RowNote> : null}
			<Catalog entries={listing.entries} entry={entry} select={select} blocked={blocked} refresh={refresh} />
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

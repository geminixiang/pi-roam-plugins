import { SegmentedControl } from "@earendil-works/elanor-react";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	type MakeProps,
	RowList,
	useMakeState,
	useMessages,
	useThings,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import { AGENT_NAMES, AGENT_TITLES } from "../../acp/agents.ts";
import type { AcpSessionInput, AgentName } from "../../contract.ts";
import { messages } from "../../i18n/messages.ts";

export function SessionMake({ workspace, onState }: MakeProps<AcpSessionInput>) {
	const { t } = useMessages(messages);
	const [agent, setAgent] = useState<AgentName>("claude");
	const [location, setLocation] = useState<Location | null>(null);
	const devices = useThings(workspace, { kind: ThisDevice });
	const here = devices.kind === "ready" ? devices.rows[0]?.thing : undefined;
	useMakeState(onState, () => {
		if (location === null) return { kind: "missing", line: t("chooseFolder") };
		if (here === undefined) return { kind: "missing", line: "" };
		if (location.machine !== here) return { kind: "missing", line: t("thisDeviceOnly") };
		const folder = location.folder;
		const base = folder.replace(/\/+$/, "").split("/").at(-1) || folder;

		return { kind: "ready", name: `${AGENT_TITLES[agent]} · ${base}`, input: { agent, folder } };
	}, [agent, location, here, t]);
	return (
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
			<ValueRow
				control={
					<LocationPicker
						empty={messages.message("chooseFolder")}
						look="row"
						onChange={setLocation}
						value={location}
						workspace={workspace}
					/>
				}
				label={t("folder")}
			/>
		</RowList>
	);
}

import { Dropdown } from "@earendil-works/elanor-react";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useMessages, usePopup, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { remoteMode, ALLOW_ALL, type CodingAgentId, CodingAgentKind } from "../contract.ts";
import { messages } from "../../i18n/messages.ts";
import styles from "./start-agents.module.css";

const MODES = ["agent", "mode", "modes"] as const;
const MODEL = ["model"] as const;

export function useModeName(): (mode: { readonly value: string; readonly name: string }) => string {
	const { t } = useMessages(messages);
	return ({ value, name }) => (value === ALLOW_ALL ? t("allowAll") : name);
}

export function ModePicker({
	workspace,
	thing,
	className,
	arrow = false,
	remote = false,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: CodingAgentId;
	readonly className?: string | undefined;

	readonly arrow?: boolean;
	readonly remote?: boolean;
}) {
	const { t } = useMessages(messages);
	const nameOf = useModeName();
	const popup = usePopup();
	const hold = useThing(CodingAgentKind, workspace, thing, MODES);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind !== "ready") return null;
	const { agent, mode: saved, modes: available } = hold.held.data;
	const mode = remote ? remoteMode(agent, saved) : saved;
	const modes = remote ? available.filter((item) => item.value !== ALLOW_ALL) : available;
	if (modes.length === 0) return null;
	const { configure } = hold.held.can;
	const now = modes.find(({ value }) => value === mode);
	return (
		<Dropdown.Root
			disabled={configure === undefined || action.pending}
			onOpenChange={(open) => popup.onOpenChange(open)}
			onValueChange={(next) => {
				if (next === null || next === mode || configure === undefined) return;
				void action.run((ctx) => configure.setMode({ mode: next }, ctx));
			}}
			open={popup.open}
			value={mode}
		>
			<Dropdown.Trigger
				aria-label={t("mode")}
				className={className}
				data-acp-mode={mode}
				density="compact"
				title={action.error}
				variant="ghost"
			>
				<Dropdown.Value>
					{() => (mode === ALLOW_ALL ? t("allowAllShort") : now === undefined ? mode : nameOf(now))}
				</Dropdown.Value>
				{arrow ? <Dropdown.Icon /> : null}
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{modes.map((one) => (
								<Dropdown.Item data-acp-mode-choice={one.value} key={one.value} value={one.value}>
									<Dropdown.ItemText>{nameOf(one)}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

export function ChatMode({ where: { workspace, session, conversation } }: ComposerButtonProps) {
	const params = useMemo(
		() => (session === undefined || conversation === undefined ? undefined : { session, conversation }),
		[session, conversation],
	);
	const choice = useHeld(ConversationChoice, params, MODEL);
	const provider = choice.kind === "ready" ? choice.held.data.model?.provider : undefined;
	const agents = useThings(workspace, { kind: CodingAgentKind });
	const thing = agents.kind === "ready" ? agents.rows.find((row) => row.thing === provider)?.thing : undefined;
	if (thing === undefined || !session) return null;
	return <SessionMode where={{ workspace, session, conversation }} thing={thing as CodingAgentId} />;
}
function SessionMode({
	where,
	thing,
}: {
	where: ComposerButtonProps["where"] & { session: NonNullable<ComposerButtonProps["where"]["session"]> };
	thing: CodingAgentId;
}) {
	const { workspace, session, conversation } = where;
	const location = useConversationLocation(session, conversation);
	const local = useThings(workspace, { kind: ThisDevice });
	if (location.kind !== "ready" || local.kind !== "ready") return null;
	const remote = location.chosen?.machine !== local.rows[0]?.thing;

	return <ModePicker className={styles.chatMode} thing={thing} remote={remote} workspace={workspace} />;
}

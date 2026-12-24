// How much an ACP agent asks before it acts, as a dropdown: beside the model in a chat, on its pill on the start
// screen. It is the agent's setting, for every chat with it; a chat at work follows with its next message.
import { Dropdown } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useMessages, usePopup, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { ALLOW_ALL, type CodingAgentId, CodingAgentKind } from "./agent-contract.ts";
import { messages } from "./messages.ts";
import styles from "./start-agents.module.css";

const MODES = ["mode", "modes"] as const;
const MODEL = ["model"] as const;

/** Its words for a mode: the agent's own, but for ours. */
export function useModeName(): (mode: { readonly value: string; readonly name: string }) => string {
	const { t } = useMessages(messages);
	return ({ value, name }) => (value === ALLOW_ALL ? t("allowAll") : name);
}

export function ModePicker({
	workspace,
	thing,
	className,
	arrow = false,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: CodingAgentId;
	readonly className?: string | undefined;
	/** Whether it shows a ▾: a chat's footer has none on its pickers. */
	readonly arrow?: boolean;
}) {
	const { t } = useMessages(messages);
	const nameOf = useModeName();
	const popup = usePopup();
	const hold = useThing(CodingAgentKind, workspace, thing, MODES);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind !== "ready") return null;
	const { mode, modes } = hold.held.data;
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
					{() => (mode === ALLOW_ALL ? "YOLO" : now === undefined ? mode : nameOf(now))}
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

/** The mode in a chat's footer, while the chat works with an ACP agent. */
export function ChatMode({ where: { workspace, session, conversation } }: ComposerButtonProps) {
	const params = useMemo(
		() => (session === undefined || conversation === undefined ? undefined : { session, conversation }),
		[session, conversation],
	);
	const choice = useHeld(ConversationChoice, params, MODEL);
	const provider = choice.kind === "ready" ? choice.held.data.model?.provider : undefined;
	const agents = useThings(workspace, { kind: CodingAgentKind });
	const thing = agents.kind === "ready" ? agents.rows.find((row) => row.thing === provider)?.thing : undefined;
	if (thing === undefined) return null;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- listed as a thing of this kind.
	return <ModePicker className={styles.chatMode} thing={thing as unknown as CodingAgentId} workspace={workspace} />;
}

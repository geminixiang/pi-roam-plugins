import { Dropdown } from "@earendil-works/elanor-react";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Action,
	useAction,
	useHeld,
	useMe,
	useMessages,
	usePopup,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { remoteMode, ALLOW_ALL, type CodingAgentId, CodingAgentKind } from "../contract.ts";
import { CustomAgentKind, type CustomAgentId } from "../custom.ts";
import { messages } from "../../i18n/messages.ts";
import styles from "./start-agents.module.css";

const MODES = ["agent", "mode", "modes"] as const;
const MODEL = ["model"] as const;

export function useModeName(): (mode: { readonly value: string; readonly name: string }) => string {
	const { t } = useMessages(messages);
	return ({ value, name }) => (value === ALLOW_ALL ? t("allowAll") : value === "" ? t("customAsk") : name);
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
	const hold = useThing(CodingAgentKind, workspace, thing, MODES);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind !== "ready") return null;
	const { agent, mode: saved, modes: available } = hold.held.data;
	const mode = remote ? remoteMode(agent, saved) : saved;
	const modes = remote ? available.filter((item) => item.value !== ALLOW_ALL) : available;
	if (modes.length === 0) return null;
	const { configure } = hold.held.can;
	return (
		<ModeControl
			mode={mode}
			modes={modes}
			arrow={arrow}
			className={className}
			action={action}
			configure={configure}
		/>
	);
}

const CUSTOM_MODES = ["mode", "modes"] as const;
export function CustomModePicker({
	workspace,
	thing,
	arrow = false,
	className,
}: {
	workspace: WorkspaceId;
	thing: CustomAgentId;
	arrow?: boolean;
	className: string;
}) {
	const me = useMe();
	const hold = useThing(CustomAgentKind, workspace, thing, CUSTOM_MODES);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind !== "ready" || me?.kind !== "person" || !me.owner) return null;
	const { mode, modes } = hold.held.data;
	const { configure } = hold.held.can;
	return (
		<ModeControl
			mode={mode}
			modes={modes}
			arrow={arrow}
			className={className}
			action={action}
			configure={configure}
		/>
	);
}

function ModeControl({
	mode,
	modes,
	arrow,
	className,
	action,
	configure,
}: {
	mode: string;
	modes: readonly { value: string; name: string }[];
	arrow: boolean;
	className: string | undefined;
	action: Action;
	configure: { setMode(args: { mode: string }, ctx: Context): Promise<unknown> } | undefined;
}) {
	const { t } = useMessages(messages);
	const nameOf = useModeName();
	const popup = usePopup();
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
	const customs = useThings(workspace, { kind: CustomAgentKind });
	const thing = agents.kind === "ready" ? agents.rows.find((row) => row.thing === provider)?.thing : undefined;
	const custom = customs.kind === "ready" ? customs.rows.find((row) => row.thing === provider)?.thing : undefined;
	if (!session || (!thing && !custom)) return null;
	return (
		<SessionMode
			where={{ workspace, session, conversation }}
			thing={thing as CodingAgentId | undefined}
			custom={custom as CustomAgentId | undefined}
		/>
	);
}
function SessionMode({
	where,
	thing,
	custom,
}: {
	where: ComposerButtonProps["where"] & { session: NonNullable<ComposerButtonProps["where"]["session"]> };
	thing: CodingAgentId | undefined;
	custom: CustomAgentId | undefined;
}) {
	const { workspace, session, conversation } = where;
	const location = useConversationLocation(session, conversation);
	const local = useThings(workspace, { kind: ThisDevice });
	if (location.kind !== "ready" || local.kind !== "ready") return null;
	const remote = location.chosen?.machine !== local.rows[0]?.thing;

	if (custom)
		return location.chosen && !remote ? (
			<CustomModePicker className={styles.chatMode} thing={custom} workspace={workspace} />
		) : null;
	if (!thing) return null;
	return <ModePicker className={styles.chatMode} thing={thing} remote={remote} workspace={workspace} />;
}

import { Button, ButtonLink } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import {
	CheckIcon,
	ErrorLine,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { useMemo } from "react";
import type { Service } from "../catalog/services.ts";
import { messages } from "../i18n/messages.ts";
import styles from "./connectors.module.css";
import { ServiceLogo } from "./service-logo.tsx";
import type { Connection } from "./use-connections.ts";

const MCP_SIGN_IN = flowOf(McpServerKind);
const LOCAL_PAGE_METHODS = ["oauth"] as const;

type CardProps = {
	readonly service: Service;
	readonly pi: WorkspaceId;
	readonly connection: Connection | undefined;
	readonly mayAdd: boolean;
};

export function ConnectorCard({ service, pi, connection, mayAdd }: CardProps) {
	const { t } = useMessages(messages);
	const status = connection?.server.data.status.kind;
	return (
		<li className={styles.card} data-connector={service.id} data-status={status ?? "none"}>
			<ServiceLogo service={service.id} />
			<div className={styles.words}>
				<strong>{service.name}</strong>
				<span>{t(service.id)}</span>
			</div>
			{connection === undefined ? (
				<Connect mayAdd={mayAdd} pi={pi} service={service} />
			) : (
				<Connected pi={pi} service={service} server={connection.server} thing={connection.thing} />
			)}
		</li>
	);
}

function Connect({ service, pi, mayAdd }: Omit<CardProps, "connection">) {
	const { t } = useMessages(messages);
	const makeIn = useMakeIn();
	const action = useAction(undefined);
	const connect = () =>
		action.run((ctx) =>
			makeIn(
				pi,
				McpServerKind,
				{ name: service.name, input: { transport: { kind: "http", url: service.url } } },
				ctx,
			),
		);
	return (
		<>
			<Button
				className={styles.action}
				density="compact"
				disabled={!mayAdd}
				hierarchy="secondary"
				onClick={() => void connect()}
				pending={action.pending}
			>
				{t("connect")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

function Connected({
	service,
	pi,
	thing,
	server,
}: {
	readonly service: Service;
	readonly pi: WorkspaceId;
	readonly thing: ThingId;
	readonly server: Connection["server"];
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const links = useLinks();
	const { status, tools } = server.data;
	return (
		<>
			<ButtonLink
				className={styles.action}
				density="compact"
				hierarchy="tertiary"
				href={links.href({ kind: "thing", workspace: pi, thing }, { kind: "settings" })}
			>
				{t("manage")}
			</ButtonLink>
			<div className={styles.state}>
				{status.kind === "connected" ? (
					<span className={styles.good}>
						<CheckIcon />
						{t("connected", tools.length)}
					</span>
				) : status.kind === "connecting" ? (
					<span>{t("connecting")}</span>
				) : status.kind === "failed" ? (
					<span className={styles.bad}>
						{t("failed")} · {text(status.problem.message)}
					</span>
				) : (
					<SignIn name={service.name} server={server} thing={thing} />
				)}
			</div>
		</>
	);
}

function SignIn({
	name,
	thing,
	server,
}: {
	readonly name: string;
	readonly thing: ThingId;
	readonly server: Connection["server"];
}) {
	const { t } = useMessages(messages);
	const { edit } = server.can;
	const action = useAction(edit);
	const forThing = useMemo(
		() =>
			edit === undefined
				? undefined
				: {
						thing,
						start: (method: string, ctx: Parameters<typeof edit.startSignIn>[1]) =>
							edit.startSignIn({ method }, ctx),
					},
		[edit, thing],
	);
	if (edit === undefined || forThing === undefined) return <span>{t("signInNeeded")}</span>;
	return (
		<>
			<span>{t("signInNeeded")}</span>
			<SignInForm
				flow={MCP_SIGN_IN}
				forThing={forThing}
				methods={location.protocol === "https:" ? undefined : LOCAL_PAGE_METHODS}
				name={name}
				onDone={(attempt) => void action.run((ctx) => edit.signIn({ attempt }, ctx))}
				press="button"
			/>
			<ErrorLine text={action.error} />
		</>
	);
}

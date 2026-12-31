import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import {
	ActionRow,
	AddIcon,
	AddThing,
	RowHeading,
	RowList,
	RowNote,
	SearchField,
	SheetFrame,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { SERVICES } from "../catalog/services.ts";
import { messages } from "../i18n/messages.ts";
import { OwnServerCard, ServiceCard } from "./connector-card.tsx";
import styles from "./connectors.module.css";
import { useConnections } from "./use-connections.ts";

export function ConnectorsSheet({ onClose }: { readonly onClose: () => void }) {
	const connections = useConnections();
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const [addingOther, setAddingOther] = useState(false);
	if (typeof connections === "string") {
		return (
			<SheetFrame onClose={onClose} title={t("open")}>
				<RowNote>{t(connections)}</RowNote>
			</SheetFrame>
		);
	}
	const { pi, mayAdd, of, own, connected } = connections;
	const words = query.trim().toLowerCase();
	const found = SERVICES.filter(({ id, name }) => `${name} ${t(id)}`.toLowerCase().includes(words));
	const ownFound = own.filter(({ name }) => name.toLowerCase().includes(words));
	return (
		<SheetFrame onClose={onClose} title={t("title", connected)}>
			<div className={styles.sheet} data-connectors="">
				<RowNote>{mayAdd ? t("intro") : t("cantAdd")}</RowNote>
				<SearchField autoFocus={false} onChange={setQuery} placeholder={t("search")} value={query} />
				{found.length + ownFound.length === 0 ? <RowNote>{t("noneFound")}</RowNote> : null}
				{ownFound.length === 0 ? null : (
					<>
						<RowHeading>{t("own")}</RowHeading>
						<ul className={styles.cards}>
							{ownFound.map((connection) => (
								<OwnServerCard connection={connection} key={connection.thing} pi={pi} />
							))}
						</ul>
						<RowHeading>{t("services")}</RowHeading>
					</>
				)}
				<ul className={styles.cards}>
					{found.map((service) => (
						<ServiceCard connection={of(service)} key={service.id} mayAdd={mayAdd} pi={pi} service={service} />
					))}
				</ul>
				{mayAdd ? (
					<>
						<RowNote>{t("otherHint")}</RowNote>
						<RowList>
							<ActionRow Icon={AddIcon} label={t("other")} onChoose={() => setAddingOther(true)} />
						</RowList>
					</>
				) : null}
				{addingOther ? (
					<AddThing
						onAdded={() => setAddingOther(false)}
						onClose={() => setAddingOther(false)}
						start={{ kind: McpServerKind.name }}
						workspace={pi}
					/>
				) : null}
			</div>
		</SheetFrame>
	);
}

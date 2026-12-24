// The row below the field: the agent's own settings (its model, how hard it thinks, its mode) and where it works. A
// setting with many choices gets a search: Codex offers over a hundred models.
import { SearchableDropdown } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import type { Option } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./session-view.module.css";

type Pick = (option: string, value: string) => void;

export function OptionPickers({
	options,
	folder,
	pick,
}: {
	readonly options: readonly Option[];
	readonly folder: string;
	readonly pick: Pick | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<fieldset aria-label={t("options")} className={styles.pickers}>
			{options.map((option) => (
				<Picker key={option.id} option={option} pick={pick} />
			))}
			<span className={styles.folder} title={folder}>
				{folder.split("/").at(-1)}
			</span>
		</fieldset>
	);
}

function Picker({ option, pick }: { readonly option: Option; readonly pick: Pick | undefined }) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const chosen = option.choices.find(({ value }) => value === option.value);
	const shown = useMemo(() => {
		const words = query.toLowerCase().split(/\s+/).filter(Boolean);
		return option.choices.filter(({ name, value }) =>
			words.every((word) => `${name} ${value}`.toLowerCase().includes(word)),
		);
	}, [option.choices, query]);
	return (
		<SearchableDropdown.Root
			disabled={pick === undefined}
			filter={null}
			inputValue={query}
			isItemEqualToValue={(a, b) => a.value === b.value}
			items={shown}
			itemToStringLabel={({ name }) => name}
			onInputValueChange={setQuery}
			onOpenChange={() => setQuery("")}
			onValueChange={(next) => {
				if (next !== null && next.value !== option.value) pick?.(option.id, next.value);
			}}
			value={chosen ?? null}
		>
			<SearchableDropdown.Trigger
				aria-label={option.name}
				data-acp-option={option.id}
				density="compact"
				variant="ghost"
			>
				{chosen?.name ?? option.value}
			</SearchableDropdown.Trigger>
			<SearchableDropdown.Portal>
				<SearchableDropdown.Positioner>
					<SearchableDropdown.Popup aria-label={option.name}>
						{option.choices.length > 8 ? (
							<SearchableDropdown.InputGroup>
								<SearchableDropdown.Input aria-label={t("search")} placeholder={t("search")} />
							</SearchableDropdown.InputGroup>
						) : null}
						<SearchableDropdown.List>
							{(choice: Option["choices"][number]) => (
								<SearchableDropdown.Item key={choice.value} value={choice}>
									{choice.name}
									<SearchableDropdown.ItemIndicator />
								</SearchableDropdown.Item>
							)}
						</SearchableDropdown.List>
					</SearchableDropdown.Popup>
				</SearchableDropdown.Positioner>
			</SearchableDropdown.Portal>
		</SearchableDropdown.Root>
	);
}

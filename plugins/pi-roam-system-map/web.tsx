import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { LayersIcon, type MakeProps, thingPage, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { MapKind, MapView, type Spec } from "./contract.ts";
import { starter, validate } from "./model.ts";
import { messages } from "./messages.ts";
import { Diagram, read } from "./diagram.tsx";
import styles from "./map.module.css";
function Make({ onState }: MakeProps<Spec>) {
	const { t } = useMessages(messages);
	const [mode, setMode] = useState("start");
	const [json, setJson] = useState(JSON.stringify(starter, null, 2));
	useMakeState(onState, () => {
		try {
			const input = mode === "start" ? starter : validate(JSON.parse(json));
			return { kind: "ready", name: input.title, input };
		} catch (e) {
			return { kind: "missing", line: String(e) };
		}
	}, [mode, json]);
	return (
		<div className={styles.make}>
			<label>
				{t("format")}{" "}
				<select value={mode} onChange={(e) => setMode(e.target.value)}>
					<option value="start">{t("start")}</option>
					<option value="custom">{t("custom")}</option>
				</select>
			</label>
			{mode === "custom" && (
				<textarea aria-label={t("custom")} rows={12} value={json} onChange={(e) => setJson(e.target.value)} />
			)}
		</div>
	);
}
export default defineFacet((_host, self) => {
	thingPage(self, MapKind, {
		title: messages.message("title"),
		icon: LayersIcon,
		views: [{ id: MapView, title: messages.message("view"), area: "main", component: Diagram, read }],
		make: { component: Make },
	});
	self.contribute(Translations, messages.translations);
});

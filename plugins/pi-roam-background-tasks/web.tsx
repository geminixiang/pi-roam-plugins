import { BACKGROUND_CONTEXT as ctx, defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { useMessages, useHeld } from "@earendil-works/pi-roam/v1/web";
import { composerPart, entryRenderer, type EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { Completion } from "./completion.ts";
import { TaskPanel } from "./contract.ts";
import { background } from "./plugin.ts";
import { words } from "./ui/activity-plugin.ts";
import { ActivityPanel, sessionActivity } from "./ui/activity/panel.tsx";
const fields = ["tasks", "archived"] as const;
function Bar({ session }: { session: SessionId }) {
	const hold = useHeld(TaskPanel, { session }, fields);
	if (hold.kind !== "ready") return null;
	const { data, plain } = hold.held;
	return (
		<ActivityPanel
			kind="background"
			items={data.tasks.map((task) => ({
				...task,
				archived: data.archived.includes(task.id),
				read: (known) => plain.readLog({ id: task.id, known }, ctx),
				stop: () => plain.stop({ id: task.id }, ctx),
				archive: (value) => plain.archive({ ids: [task.id], action: value ? "archive" : "restore" }, ctx),
			}))}
		/>
	);
}
const Button = sessionActivity(Bar);
function Finished({ entry }: EntryRendererProps<{ label: string; status: string }>) {
	const { t } = useMessages(words);
	const { label, status } = entry.data;
	const result =
		status === "succeeded"
			? "activitydone"
			: status === "timed-out"
				? "activitytimeout"
				: status === "lost"
					? "activitylost"
					: "activityfailed";
	return (
		<span data-background-result={status} style={{ overflowWrap: "anywhere" }}>
			<bdi>{label || t("activitytitle")}</bdi> · {t(result)}
		</span>
	);
}
export default defineFacet((_host, self) => {
	entryRenderer(self, Completion, Finished);
	composerPart(self, { slot: "below", part: background.id("panel"), component: Button });
	self.contribute(Translations, words.translations);
});

import { BACKGROUND_CONTEXT as ctx, defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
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
				read: async () => (await plain.read({ id: task.id }, ctx)).output,
				stop: () => plain.stop({ id: task.id }, ctx),
				archive: (value) => plain.archive({ ids: [task.id], action: value ? "archive" : "restore" }, ctx),
			}))}
		/>
	);
}
const Button = sessionActivity(Bar);
export default defineFacet((_host, self) => {
	composerPart(self, { slot: "below", part: background.id("panel"), component: Button });
	self.contribute(Translations, words.translations);
});

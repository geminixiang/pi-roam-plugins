import { requestForm } from "@earendil-works/pi-roam/v1/web";
import { Follow } from "./follow.ts";
import { FollowForm } from "./follow-form.tsx";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { matrix } from "./plugin.ts";
import { MatrixButton } from "./sidebar.tsx";
import { AccountKind } from "./account.ts";
import { AccountSettings } from "./account-view.tsx";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, ForumIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { kind, names, messages } from "./contract.ts";
export default defineFacet((_host, self) => {
	requestForm(self, Follow, FollowForm, { icon: ForumIcon });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: matrix.id("sidebar"), order: 4, component: MatrixButton },
	]);
	thingPage(self, AccountKind, {
		title: messages.message("accountTitle"),
		icon: ForumIcon,
		configuration: true,
		views: [],
		settings: { component: AccountSettings },
	});
	self.contribute(Translations, messages.translations);
	switchesPage(self, kind, {
		makeRow: CheckRow,
		title: messages.message("title"),
		icon: ForumIcon,
		switches: names,
		note: messages.message("note"),
		hiddenLine: messages.message("hidden"),
		labels: {
			rooms: { label: messages.message("rooms") },
			read: { label: messages.message("read") },
			poll: { label: messages.message("poll") },
		},
	});
});

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { messages } from "./i18n/messages.ts";
import { inboxPlugin } from "./plugin.ts";
import { SidebarButton } from "./ui/sidebar-button.tsx";

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "header", part: inboxPlugin.id("sidebar"), order: 2.5, component: SidebarButton },
	]);
	self.contribute(Translations, messages.translations);
});

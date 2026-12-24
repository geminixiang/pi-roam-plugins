import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./i18n/messages.ts";
import { connectorsPlugin } from "./plugin.ts";
import { SidebarButton } from "./ui/sidebar-button.tsx";
import { StartScreenButton } from "./ui/start-screen-button.tsx";

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "below", part: connectorsPlugin.id("open"), component: StartScreenButton });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: connectorsPlugin.id("sidebar"), order: 3, component: SidebarButton },
	]);
	self.contribute(Translations, messages.translations);
});

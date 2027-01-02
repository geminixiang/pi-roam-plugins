import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { Preview } from "./ui/preview.tsx";
import { messages } from "./i18n/messages.ts";

export default defineFacet((_host, self) => {
	pageHold(self, Preview);
	self.contribute(Translations, messages.translations);
});

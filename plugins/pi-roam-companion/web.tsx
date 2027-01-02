import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { registerCompanions } from "./companions.tsx";
import { messages } from "./messages.ts";
import { registerVoice } from "./voice/button.tsx";
import { voiceMessages } from "./voice/messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, [...messages.translations, ...voiceMessages.translations]);
	registerVoice(self);
	registerCompanions(self);
});

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./i18n/messages.ts";
import { dictationPlugin } from "./plugin.ts";
import { DictationLine } from "./ui/dictation-line.tsx";
import { MicrophoneButton } from "./ui/microphone-button.tsx";

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "controls", part: dictationPlugin.id("microphone"), component: MicrophoneButton });
	composerPart(self, { slot: "below", part: dictationPlugin.id("line"), component: DictationLine });
	self.contribute(Translations, messages.translations);
});

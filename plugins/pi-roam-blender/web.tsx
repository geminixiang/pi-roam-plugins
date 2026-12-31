import { fileViewer } from "@earendil-works/pi-roam/v1/web/files";
import { BlendFile } from "./file-viewer.tsx";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { LayersIcon } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { BlenderPane } from "./pane.ts";
import { blender } from "./plugin.ts";
import { StudioPane } from "./studio.tsx";
const messages = blender.messages({ en: { title: "Blender" } });
export default defineFacet((_host, self) => {
	fileViewer(self, {
		viewer: blender.id("blend"),
		title: messages.message("title"),
		extensions: ["blend"],
		holds: "bytes",
		component: BlendFile,
	});
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		sidePart({
			token: BlenderPane,
			title: messages.message("title"),
			icon: LayersIcon,
			component: StudioPane,
			keepMounted: true,
		}),
	]);
});

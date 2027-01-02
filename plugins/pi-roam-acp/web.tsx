import { AcpBar } from "./ui/acp-bar.tsx";

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { requestForm, SmartToyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type ComposerButtonProps, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./i18n/messages.ts";
import { AcpSessionKind, SessionView } from "./legacy/contract.ts";
import { SESSION_READ, SessionScreen } from "./legacy/ui/session-view.tsx";
import { acpPlugin } from "./plugin.ts";
import { CodingAgentKind, PermissionRequest, STEP_TOOL } from "./provider/contract.ts";
import { AGENT_SETTINGS_READ, AgentMake, AgentSettings } from "./provider/ui/agent-settings.tsx";
import { CustomAgentKind } from "./provider/custom.ts";
import { CustomPermissionRequest } from "./provider/custom-permission.ts";
import { CustomMake, CustomSettings, CUSTOM_SETTINGS_READ } from "./provider/ui/custom-settings.tsx";
import { ChatMode } from "./provider/ui/mode-picker.tsx";
import { PermissionForm } from "./provider/ui/permission-form.tsx";
import { StartAgents } from "./provider/ui/start-agents.tsx";
import { UsageDetail } from "./provider/ui/usage-detail.tsx";
import { stepCard } from "./provider/ui/step-card.tsx";

function Footer(props: ComposerButtonProps) {
	return (
		<>
			<ChatMode {...props} />
			{props.where.session && <UsageDetail key={props.where.session} session={props.where.session} />}
		</>
	);
}
export default defineFacet((_host, self) => {
	thingPage(self, AcpSessionKind, {
		title: messages.message("kindTitle"),
		icon: SmartToyIcon,
		views: [
			{
				id: SessionView,
				title: messages.message("view"),
				area: "main",
				component: SessionScreen,
				read: SESSION_READ,
			},
		],
	});
	thingPage(self, CodingAgentKind, {
		title: messages.message("agentKind"),
		icon: SmartToyIcon,
		views: [],
		configuration: true,
		make: { component: AgentMake },
		settings: { component: AgentSettings, read: AGENT_SETTINGS_READ },
	});
	thingPage(self, CustomAgentKind, {
		title: messages.message("customKind"),
		icon: SmartToyIcon,
		views: [],
		configuration: true,
		make: { component: CustomMake },
		settings: { component: CustomSettings, read: CUSTOM_SETTINGS_READ },
	});
	composerPart(self, { slot: "below", part: acpPlugin.id("agents"), component: StartAgents });
	composerPart(self, { slot: "footer", part: acpPlugin.id("mode"), component: Footer });
	toolCard(self, STEP_TOOL, stepCard);
	requestForm(self, PermissionRequest, PermissionForm);
	requestForm(self, CustomPermissionRequest, PermissionForm);
	composerPart(self, { slot: "below", part: acpPlugin.id("activity"), component: AcpBar });

	self.contribute(Translations, messages.translations);
});

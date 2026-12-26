import { AcpBar } from "./ui/acp-bar.tsx";

import { defineFacet, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { requestForm, SmartToyIcon, thingPage, useThing } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { composerPart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./i18n/messages.ts";
import { type AcpSessionId, AcpSessionKind, SessionView } from "./legacy/contract.ts";
import { SessionMake } from "./legacy/ui/session-make.tsx";
import { SESSION_READ, SessionScreen } from "./legacy/ui/session-view.tsx";
import { acpPlugin } from "./plugin.ts";
import { CodingAgentKind, PermissionRequest, STEP_TOOL } from "./provider/contract.ts";
import { AGENT_SETTINGS_READ, AgentMake, AgentSettings } from "./provider/ui/agent-settings.tsx";
import { ChatMode } from "./provider/ui/mode-picker.tsx";
import { PermissionForm } from "./provider/ui/permission-form.tsx";
import { StartAgents } from "./provider/ui/start-agents.tsx";
import { stepCard } from "./provider/ui/step-card.tsx";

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
		make: { component: SessionMake },
	});
	thingPage(self, CodingAgentKind, {
		title: messages.message("agentKind"),
		icon: SmartToyIcon,
		views: [],
		configuration: true,
		make: { component: AgentMake },
		settings: { component: AgentSettings, read: AGENT_SETTINGS_READ },
	});
	composerPart(self, { slot: "below", part: acpPlugin.id("agents"), component: StartAgents });
	composerPart(self, { slot: "footer", part: acpPlugin.id("mode"), component: ChatMode });
	toolCard(self, STEP_TOOL, stepCard);
	requestForm(self, PermissionRequest, PermissionForm);
	self.contribute(CodingRailRows, [{ kind: AcpSessionKind.name, mark: Mark }]);
	composerPart(self, { slot: "below", part: acpPlugin.id("activity"), component: AcpBar });

	self.contribute(Translations, messages.translations);
});

const LIVE = ["live"] as const;

function Mark({ row }: { readonly row: RailRow }) {
	return row.kind === "thing" ? <WorkMark thing={row.thing as AcpSessionId} workspace={row.workspace} /> : null;
}

function WorkMark({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: AcpSessionId }) {
	const hold = useThing(AcpSessionKind, workspace, thing, LIVE);
	if (hold.kind !== "ready") return null;
	const { state, error } = hold.held.data.live;
	if (state === "asking") return <SessionMark status="unread" />;
	if (state !== "resting") return <SessionMark status="working" />;
	return error === "" ? null : <SessionMark reason={error} status="failed" />;
}

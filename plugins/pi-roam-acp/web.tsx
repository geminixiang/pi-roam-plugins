// The page: the kind's view and make form, and its sessions in the coding app's rail with a mark while one works.
import { defineFacet, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { requestForm, SmartToyIcon, thingPage, useThing } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { composerPart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { CodingAgentKind, PermissionRequest, STEP_TOOL } from "./agent-contract.ts";
import { AGENT_SETTINGS_READ, AgentMake, AgentSettings } from "./agent-pages.tsx";
import { type AcpSessionId, AcpSessionKind, SessionView } from "./contract.ts";
import { messages } from "./messages.ts";
import { ChatMode } from "./mode-picker.tsx";
import { PermissionForm } from "./permission-form.tsx";
import { SessionMake } from "./session-make.tsx";
import { SESSION_READ, SessionScreen } from "./session-view.tsx";
import { acpPlugin } from "./plugin.ts";
import { StartAgents } from "./start-agents.tsx";
import { stepCard } from "./step-card.tsx";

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
	self.contribute(Translations, messages.translations);
});

const LIVE = ["live"] as const;

function Mark({ row }: { readonly row: RailRow }) {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a row of this kind, by its registration.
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

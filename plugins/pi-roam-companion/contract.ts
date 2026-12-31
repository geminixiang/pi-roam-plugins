import { anyOf, marked, oneOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { companionPlugin } from "./plugin.ts";

export const avatars = [
	"sprout",
	"fox",
	"cat",
	"bunny",
	"bear",
	"puppy",
	"panda",
	"penguin",
	"owl",
	"axolotl",
] as const;
export const Avatar = companionPlugin.mark("avatar", oneOf("", ...avatars), "");
export const ChosenSessions = companionPlugin.selection("chosen-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(...avatars.map((avatar) => marked(Avatar, avatar))),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

export function avatarChange(workspace: WorkspaceId, avatar: string | null) {
	if (avatar !== null && !avatars.some((slug) => slug === avatar)) throw new Error("Unknown avatar");
	return { workspace, row: workspace, mark: Avatar.name, value: avatar ?? Avatar.fallback };
}

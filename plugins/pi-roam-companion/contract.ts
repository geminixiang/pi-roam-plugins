import { anyOf, marked, checkValue, oneOf, str, type WorkspaceId } from "@earendil-works/pi-roam/v1";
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

export const Nickname = companionPlugin.mark(
	"nickname",
	str({
		max: 32,
		pattern: String.raw`^(?:[^\p{C}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]|(?<=\p{Emoji})[\uFE0E\uFE0F]|(?<=\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)\u200D(?=\p{Extended_Pictographic}))*$`,
	}),
	"",
);

export function validNickname(value: string) {
	return (
		!checkValue(Nickname.schema, value) && /[\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(value)
	);
}

export function nicknameOf(marks: Readonly<Record<string, unknown>>) {
	const value = marks[Nickname.name];
	return typeof value === "string" && validNickname(value) ? value.trim() : "";
}

export function nicknameChange(workspace: WorkspaceId, name: string | null) {
	if (name !== null && !validNickname(name)) throw new Error("Invalid nickname");
	return { workspace, row: workspace, mark: Nickname.name, value: name?.trim() ?? Nickname.fallback };
}

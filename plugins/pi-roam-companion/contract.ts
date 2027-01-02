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

export const VoiceSessions = companionPlugin.selection("voice-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

export function normalizeName(value: string) {
	return value.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
}

export function reservedNickname(value: string) {
	const name = normalizeName(value).replace(/[\p{P}\p{M}]/gu, "");
	return /^(?:pi|π|派|piroam|agent|main|mainagent|主代理|主代理人|主agent|背後的agent|目前|當前|当前|現在|现在|這個|这个|這裡|剛才|剛剛|剛才那個|剛剛那個|刚才|刚刚|刚才那个|刚刚那个|上一個|上一个|上次|那個|那个|他|她|它|祂|你|我|ta|current|default|previous|last|this|that|him|her|it)(?:的?(?:agent|對話|对话|代理|session|chat))?$/u.test(
		name,
	);
}

export function validNickname(value: string) {
	return (
		!checkValue(Nickname.schema, value) &&
		/[\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(value) &&
		!reservedNickname(value)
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

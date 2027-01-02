import { sessionOf, type SessionId, type WorkspaceId, type SelectionRow } from "@earendil-works/pi-roam/v1";
import { Avatar, avatars, nicknameOf } from "../contract.ts";

export function normalizeName(value: string) {
	return value.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
}

const animalNames: Record<(typeof avatars)[number], string[]> = {
	sprout: ["嫩芽", "小芽", "小草", "芽芽"],
	fox: ["狐狸", "小狐狸", "小狐"],
	cat: ["小貓", "貓", "貓咪", "小猫", "猫", "猫咪"],
	bunny: ["兔子", "兔兔", "小兔", "小兔子", "兔", "rabbit"],
	bear: ["小熊", "熊", "熊熊"],
	puppy: ["小狗", "小狗狗", "狗", "狗狗", "dog"],
	panda: ["貓熊", "熊貓", "熊猫", "猫熊"],
	penguin: ["企鵝", "企鵝仔", "企鹅"],
	owl: ["貓頭鷹", "猫头鹰"],
	axolotl: ["六角恐龍", "六角恐龙", "蠑螈"],
};
const origin =
	/^(?:pi|π|派|piroam|主agent|主代理|main|current|default|目前|當前|当前|這個)(?:的?(?:對話|agent|代理))?$/u;
const previous =
	/^(?:last|previous|剛才那個|剛剛那個|上一個|他|她|它|ta|刚才那个|刚刚那个|上一个)(?:的?(?:對話|agent|代理))?$/u;
const mascotNames = new Map<string, string[]>(avatars.map((id) => [id, [id, ...animalNames[id]]]));
type Identity = { name: string; nickname: string };
export function recipients(rows: readonly Pick<SelectionRow<WorkspaceId>, "row" | "name" | "marks">[]) {
	const identities = new Map<SessionId, Identity>();
	const names = new Map<string, SessionId | null>();
	function add(key: string, session: SessionId) {
		if (!key) return;
		const existing = names.get(key);
		if (existing === undefined) names.set(key, session);
		else if (existing !== session && existing !== null) names.set(key, null);
	}
	for (const row of rows) {
		const session = sessionOf(row.row);
		const nickname = nicknameOf(row.marks);
		identities.set(session, { name: row.name, nickname });
		add(normalizeName(row.name), session);
		if (nickname) add(normalizeName(nickname), session);
		const avatar = row.marks[Avatar.name];
		if (typeof avatar === "string") for (const key of mascotNames.get(avatar) ?? []) add(key, session);
	}
	return { identities, names };
}
export type Directory = ReturnType<typeof recipients>;
export type Address = { session: SessionId; label: string; spoken: string };
export type Resolution = Address | "missingTarget" | "multipleTargets" | "unknownTarget" | "loadingTargets";
export function resolve(
	directory: Directory | undefined,
	first: SessionId | undefined,
	last: Address | undefined,
	spoken: string,
): Resolution {
	if (!directory) return "loadingTargets";
	const key = normalizeName(spoken);
	if (!key) return "missingTarget";
	const { names, identities } = directory;
	const match = names.get(key);
	let session: SessionId | undefined;
	if (origin.test(key)) session = first;
	else if (previous.test(key)) session = last?.session;
	else {
		if (match === null) return "multipleTargets";
		if (!match) return "unknownTarget";
		session = match;
	}
	if (match !== undefined && match !== session) return "multipleTargets";
	if (!session) return "missingTarget";
	const person = identities.get(session);
	if (!person) return "unknownTarget";
	const label = person.nickname || person.name || spoken;
	return { session, label, spoken: previous.test(key) && last ? last.spoken : spoken };
}

export function spokenAddress(text: string) {
	const words = text.trim();
	const request = words.match(
		/^(?:(?:麻煩|請|请|再|你|幫我|帮我|幫忙|帮忙|可以|能不能)\s*)*(?:問問|问问|問|问|告訴|告诉|轉告|转告|轉交給|转交给|傳給|传给|跟|找|ask\b|tell\b)\s*(?:一下|一聲|一声)?\s*([^，,：:。？！!?\n]+)[，,：:。？！!?\n]/iu,
	);
	if (request) return request[1].trim();
	const addressed = words.match(/^([^，,：:。？！!?\n]+?)[：:，,]/u);
	if (addressed) return addressed[1].trim();
	return /^(?:pi|派|π)(?:\s|$)/iu.test(words) ? "Pi" : "";
}

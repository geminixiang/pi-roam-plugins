import assert from "node:assert/strict";
import { it } from "node:test";
import { anyOf, checkValue, marked, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
	Avatar,
	avatarChange,
	avatars,
	ChosenSessions,
	Nickname,
	nicknameChange,
	nicknameOf,
	normalizeName,
	reservedNickname,
	VoiceSessions,
} from "../contract.ts";

it("selects every stored avatar but not the removal fallback", () => {
	assert.deepEqual(ChosenSessions.spec.where, anyOf(...avatars.map((slug) => marked(Avatar, slug))));
	for (const slug of avatars) {
		assert.equal(checkValue(Avatar.schema, slug), undefined);
		assert.deepEqual(avatarChange(PI_WORKSPACE, slug), {
			workspace: PI_WORKSPACE,
			row: PI_WORKSPACE,
			mark: "geminixiang.companion.avatar",
			value: slug,
		});
	}
	assert.equal(avatarChange(PI_WORKSPACE, null).value, Avatar.fallback);
	assert.equal(checkValue(Avatar.schema, Avatar.fallback), undefined);
	assert.ok(!avatars.some((slug) => slug === Avatar.fallback));
});

it("rejects arbitrary values at both the picker and mark boundary", () => {
	assert.throws(() => avatarChange(PI_WORKSPACE, ""));
	assert.throws(() => avatarChange(PI_WORKSPACE, "wolf"));
	for (const value of ["wolf", null, { avatar: "cat" }, false]) assert.ok(checkValue(Avatar.schema, value));
});

it("keeps the first row stable and adds five different companions", () => {
	assert.deepEqual(avatars.slice(0, 5), ["sprout", "fox", "cat", "bunny", "bear"]);
	assert.deepEqual(avatars.slice(5), ["puppy", "panda", "penguin", "owl", "axolotl"]);
	assert.equal(new Set(avatars).size, avatars.length);
});

it("includes sessions without mascots only in the voice selection", () => {
	assert.deepEqual(VoiceSessions.spec.rows, ChosenSessions.spec.rows);
	assert.equal(VoiceSessions.spec.depth, "below");
	assert.equal(VoiceSessions.spec.where, undefined);
});

it("stores only a personal nickname and keeps avatar changes independent", () => {
	const marks: Record<string, string> = {};
	const change = nicknameChange(PI_WORKSPACE, "  小鹿 👩🏼‍🔧  ");
	assert.deepEqual(change, {
		workspace: PI_WORKSPACE,
		row: PI_WORKSPACE,
		mark: "geminixiang.companion.nickname",
		value: "小鹿 👩🏼‍🔧",
	});
	marks[change.mark] = change.value;
	for (const avatar of ["fox", null, "cat"]) {
		const edit = avatarChange(PI_WORKSPACE, avatar);
		marks[edit.mark] = edit.value;
		assert.equal(nicknameOf(marks), change.value);
	}
	const clear = nicknameChange(PI_WORKSPACE, null);
	assert.equal(clear.value, Nickname.fallback);
	marks[clear.mark] = clear.value;
	assert.equal(nicknameOf(marks), "");
	assert.equal(marks[Avatar.name], "cat");
});

it("normalizes voice references and excludes reserved names when saving and reading", () => {
	assert.equal(normalizeName("Ａ b　Ｃ"), "abc");
	for (const name of [
		"Ｐ ｉ",
		"派",
		"Pi Roam",
		"主代理",
		"主 Agent",
		"目前",
		"目前的 Agent",
		"當前",
		"當前的 Agent",
		"current",
		"default",
		"last",
		"previous",
		"上一個",
		"剛剛",
		"剛才那個",
		"剛剛那個",
		"刚刚那个",
		"当前",
		"上一个",
		"他",
		"她",
		"它",
		"TA",
		"這個",
		"那個",
	]) {
		assert.ok(reservedNickname(name), name);
		assert.throws(() => nicknameChange(PI_WORKSPACE, name));
		assert.equal(nicknameOf({ [Nickname.name]: name }), "");
	}
	assert.equal(reservedNickname("Piper"), false);
});

it("rejects invisible controls and oversize input without truncating emoji sequences", () => {
	for (const name of [
		"a\nb",
		"a\t",
		"\u202Eevil",
		"小\u200D鹿",
		"a\uFE0F",
		"a\u200B",
		"\u2066a",
		"\u2028a",
		"狸".repeat(33),
	]) {
		assert.ok(checkValue(Nickname.schema, name));
		assert.throws(() => nicknameChange(PI_WORKSPACE, name));
	}
	for (const name of ["", "  ", "..."]) assert.throws(() => nicknameChange(PI_WORKSPACE, name));
	for (const name of ["🏳️‍🌈", "小熊🐻", "🐱".repeat(32)]) assert.equal(nicknameChange(PI_WORKSPACE, name).value, name);
});

import assert from "node:assert/strict";
import { it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { VoiceSessions } from "../voice/contract.ts";
import { Avatar, Nickname, ChosenSessions } from "../contract.ts";
import { recipients, resolve, spokenAddress } from "../voice/recipients.ts";

function chat(id: string, name: string, avatar = "", nickname = "") {
	return { row: ids.workspace(id), name, marks: { [Avatar.name]: avatar, [Nickname.name]: nickname } };
}
const fox = chat("a", "Alpha-1", "fox", "小火");
const rabbit = chat("b", "Team Chat", "bunny", "橘子");
const other = chat("c", "Beta", "bunny");
const directory = recipients([fox, rabbit, other]);
it("resolves an exact personal nickname, familiar mascot or title locally without exposing a directory", () => {
	for (const spoken of ["小火", "狐狸", "小狐狸", "Fox", "ＡＬＰＨＡ-１"])
		assert.deepEqual(resolve(directory, undefined, undefined, spoken), {
			session: ids.session("a"),
			label: "小火",
			spoken,
		});
	for (const spoken of ["teamchat", "橘子"])
		assert.deepEqual(resolve(directory, ids.session("a"), undefined, spoken), {
			session: ids.session("b"),
			label: "橘子",
			spoken,
		});
});
it("does not guess when a nickname collides with a title or mascot, or when no match is safe", () => {
	const first = ids.session("a");
	const conflict = recipients([fox, rabbit, chat("c", "小火", "", "狐狸")]);
	for (const word of ["小火", "狐狸"]) assert.equal(resolve(conflict, first, undefined, word), "multipleTargets");
	for (const word of ["小兔", "兔子", "bunny"])
		assert.equal(resolve(directory, first, undefined, word), "multipleTargets");
	for (const word of ["橘", "Alpha", "not known", "狐狸和兔子"])
		assert.equal(resolve(directory, first, undefined, word), "unknownTarget");
	assert.equal(resolve(undefined, first, undefined, "Pi"), "loadingTargets");
	assert.equal(resolve(directory, undefined, undefined, "Pi"), "missingTarget");
	assert.equal(resolve(directory, first, undefined, "last"), "missingTarget");
});
it("retains the destination by ID across rename, not by title or order, and never falls back after removal", () => {
	const first = ids.session("a");
	const last = resolve(directory, first, undefined, "橘子");
	assert(typeof last !== "string");
	const moved = recipients([chat("c", "Third", "", "橘子"), chat("b", "New name", "", "黑糖"), fox]);
	for (const word of ["last", "剛才那個", "他"])
		assert.deepEqual(resolve(moved, first, last, word), { session: ids.session("b"), spoken: "橘子", label: "黑糖" });
	assert.equal(resolve(recipients([fox]), first, last, "last"), "unknownTarget");
	assert.deepEqual(resolve(moved, first, last, "Pi"), { session: first, label: "小火", spoken: "Pi" });
});
it("requires an explicit address for transcript-only delegation, never an incidental mention", () => {
	for (const prefix of ["幫我問一下狐狸，", "問狐狸：", "狐狸，", "狐狸: ", "請轉告狐狸，"])
		assert.equal(spokenAddress(prefix + "不要部署。"), "狐狸");
	assert.equal(spokenAddress("幫我查昨天狐狸在做什麼"), "");
	assert.equal(spokenAddress("ask House, what changed?"), "House");
});

it("includes sessions without mascots only in the voice selection", () => {
	assert.deepEqual(VoiceSessions.spec.rows, ChosenSessions.spec.rows);
	assert.equal(VoiceSessions.spec.depth, "below");
	assert.equal(VoiceSessions.spec.where, undefined);
});

it("does not silently route a nickname that conflicts with a call reference", () => {
	const list = recipients([fox, chat("b", "Beta", "", "Pi")]);
	assert.equal(resolve(list, ids.session("a"), undefined, "Pi"), "multipleTargets");
	assert.equal(resolve(list, undefined, undefined, "Pi"), "multipleTargets");
});

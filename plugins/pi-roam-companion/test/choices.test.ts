import assert from "node:assert/strict";
import { it } from "node:test";
import { anyOf, checkValue, marked, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { Avatar, avatarChange, avatars, ChosenSessions } from "../contract.ts";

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

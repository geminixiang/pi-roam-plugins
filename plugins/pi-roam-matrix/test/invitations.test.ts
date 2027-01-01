import test from "node:test";
import assert from "node:assert/strict";
import { acceptInvitation, invitations } from "../invitations.ts";
const room = "!demo:matrix.localhost";
const user = "@owner:matrix.localhost";
const name = "Example";
const choice = { room, user, name };
const state = {
	type: "m.room.member",
	sender: "@slackbot:matrix.localhost",
	state_key: user,
	content: { membership: "invite" },
};
const entry = { invite_state: { events: [{ type: "m.room.name", content: { name } }, state] } };
const rooms = { invite: { [room]: entry } };
test("only accept the selected current local Slack invite for this user; never join stale or arbitrary rooms", async () => {
	const calls: string[] = [];
	const join = async (path: string) => {
		calls.push(path);
		return { room_id: room };
	};
	assert.deepEqual(invitations(rooms, user), [{ id: room, name, space: false }]);
	for (const args of [
		{ ...choice, room: "!other:matrix.localhost" },
		{ ...choice, name: "renamed" },
		{ ...choice, user: "@other:matrix.localhost" },
	])
		assert.equal(await acceptInvitation(rooms, user, args, join), false);
	for (const altered of [
		{ ...state, sender: "@other:matrix.localhost" },
		{ ...state, state_key: "another" },
		{ ...state, content: { membership: "leave" } },
	])
		assert.equal(
			await acceptInvitation(
				{ invite: { [room]: { invite_state: { events: [entry.invite_state.events[0], altered] } } } },
				user,
				choice,
				join,
			),
			false,
		);
	assert.equal(await acceptInvitation({ ...rooms, join: { [room]: {} } }, user, choice, join), false);
	assert.deepEqual(calls, []);
	assert.equal(await acceptInvitation(rooms, user, choice, join), true);
	assert.deepEqual(calls, ["rooms/!demo%3Amatrix.localhost/join"]);
	await assert.rejects(acceptInvitation(rooms, user, choice, async () => ({ room_id: "other" })));
});
test("room v12 space is identified, not expanded; other servers and invalid paths are excluded", () => {
	const id = "!" + "a".repeat(43);
	const space = { invite_state: { events: [state, { type: "m.room.create", content: { type: "m.space" } }] } };
	assert.deepEqual(
		invitations({ invite: { [id]: space, "!room:example.org": entry, "!../room:matrix.localhost": entry } }, user),
		[{ id, name: id, space: true }],
	);
});

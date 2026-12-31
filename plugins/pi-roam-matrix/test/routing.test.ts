import test from "node:test";
import assert from "node:assert/strict";
import { acknowledge, empty, prune, route, valid, type Rule } from "../routing.ts";
const room = "!r:test";
const rule: Rule = {
	session: "a",
	conversation: "main",
	account: "matrix",
	room,
	id: "rule",
	mode: "wake",
	since: 2,
	grant: "grant",
	keyword: "deploy",
	mentioned: true,
	sender: "@sender:test",
};
const msg = { room, id: "$message", body: "DEPLOY", sender: rule.sender, time: 3, mentioned: true };
test("all filters intersect; irrelevant, old and unreadable messages neither wake nor leave a body in the queue", () => {
	const q = empty();
	q.rules = [rule];
	const ignored = [
		{ room: "!another:test" },
		{ sender: "someone" },
		{ mentioned: false },
		{ time: 1 },
		{ redacted: true },
		{ encrypted: true },
		{ body: "other" },
	];
	assert.deepEqual(
		route(
			q,
			q.rules,
			ignored.map((fields, i) => ({ ...msg, id: "$" + i, ...fields })),
		),
		[],
	);
	assert.equal(q.items.length, 0);
	const batch = route(q, q.rules, [
		msg,
		msg,
		{ ...msg, id: "$edit", replacesId: msg.id, body: "STOP", mentioned: false },
	]);
	assert.equal(batch.length, 1);
	assert.deepEqual(
		q.items.map((d) => d.event),
		[msg.id, "$edit"],
	);
	assert.ok(q.items.every((d) => d.request === batch[0]));
	assert.doesNotMatch(JSON.stringify(q.items), /DEPLOY|STOP/);
	q.items[0].status = "read";
	acknowledge(q, q.items[0].id, "notNeeded");
	assert.deepEqual(route(q, q.rules, [msg]), []);
	assert.equal(q.items.length, 1);
});
test("downgrading, changing the principal or revoking a grant never silently broadens access", () => {
	const g = { id: rule.grant, room, account: rule.account, session: rule.session, allowWake: false, label: "Room" };
	assert.ok(!valid(rule, [g]));
	const pending: Rule = { ...rule, mode: "pending" };
	assert.ok(valid(pending, [g]));
	assert.ok(!valid(pending, [{ ...g, session: "b" }]));
	const q = empty();
	q.rules = [pending];
	assert.deepEqual(route(q, q.rules, [msg]), []);
	assert.equal(q.items.length, 1);
	prune(q, (r) => valid(r, [{ ...g, id: "new" }]));
	assert.deepEqual(q, empty());
});

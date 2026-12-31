import test from "node:test";
import assert from "node:assert/strict";
import { activity, summarize, ruleInfo } from "../flow-summary.ts";
import { slackStatus } from "../flow-server.ts";
import { empty, route, acknowledge, type Rule } from "../routing.ts";
test("the diagram groups by session and never contains room, event or message contents", () => {
	const q = empty();
	const a = activity();
	const rule: Rule = {
		id: "rule",
		grant: "grant",
		room: "!secret:test",
		account: "account",
		conversation: "main",
		session: "a",
		since: 1,
		mentioned: true,
		mode: "wake",
	};
	q.rules = [rule, { ...rule, id: "second", session: "b", mode: "pending" }, { ...rule, id: "third" }];
	route(q, q.rules, [{ room: rule.room, id: "$secret", body: "never disclose", mentioned: true }]);
	const first = summarize(q, a);
	assert.equal(first.agents.length, 2);
	assert.equal(first.agents[0].rules, 2);
	assert.equal(first.agents[0].pending, 1);
	assert.equal(first.agents[1].quiet, 1);
	assert.equal(first.agents[0].sent, 0);
	assert.doesNotMatch(JSON.stringify(first), /secret|never disclose|grant|account/);
	a.sent.set("a", 500);
	a.paused = ["second"];
	q.items[0].status = "read";
	acknowledge(q, q.items[0].id, "notNeeded");
	a.reviewed.set("a", 900);
	const [one, two] = summarize(q, a).agents;
	assert.deepEqual([one.pending, one.sent, one.reviewed, one.paused], [0, 500, 900, false]);
	assert.deepEqual([two.pending, two.sent, two.reviewed, two.paused], [1, 0, 0, true]);
});
test("unknown, mixed and unavailable Slack states never appear connected", () => {
	const ok = { state: { state_event: "CONNECTED" } };
	assert.equal(slackStatus([ok]), "online");
	assert.equal(slackStatus([ok, {}]), "unknown");
	assert.equal(slackStatus([{ state: { state_event: "BAD_CREDENTIALS" } }]), "offline");
	assert.equal(slackStatus([]), "offline");
});
test("trusted workspace subscriptions appear without a manual room grant or pending deliveries", () => {
	const q = empty(),
		a = activity();
	q.rules.push({
		id: "r",
		grant: "trusted:acme:all:hash",
		room: "workspace:acme",
		account: "one",
		session: "agent",
		conversation: "main",
		mentioned: true,
		mode: "wake",
		since: 1,
	});
	const detail = ruleInfo(q, a);
	assert.equal(detail.length, summarize(q, a).agents[0].rules);
	assert.partialDeepStrictEqual(detail[0], {
		session: "agent",
		room: "workspace:acme",
		trusted: true,
		mention: true,
		quiet: false,
		paused: false,
		pending: 0,
		issue: false,
	});
	a.paused.push("r");
	assert.equal(ruleInfo(q, a)[0].paused, true);
	q.rules = [];
	assert.deepEqual(ruleInfo(q, a), []);
});

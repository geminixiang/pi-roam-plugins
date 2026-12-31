import assert from "node:assert/strict";
import { it } from "node:test";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { experience, rank, termsOf, type Agent } from "../experience.ts";
const agent: Agent = {
	name: "helper",
	model: null,
	location: null,
	tools: ["bash"],
	state: "idle",
	archived: false,
	conversation: "2" as ConversationKey,
};
it("prefers prior work to names and distinguishes name collisions", () => {
	const terms = termsOf("WebSocket 弱網 websocket");
	const named = experience({ ...agent, name: "websocket" }, terms, false);
	const prior = experience({ ...agent, archived: true }, terms, false);
	prior.task("verify WebSocket 重連與弱網環境", 14);
	prior.report("websocket check passed; unrelated confidential detail", 18);
	const collision = experience({ ...agent, name: "websocket" }, terms, true);
	collision.task("weak WebSocket 弱網", 23);
	const rows = rank([named.result, collision.result, prior.result]);
	assert.deepEqual(
		rows.map((r) => r.name),
		["helper", "websocket", "websocket"],
	);
	assert.deepEqual(rows[0].taskHits, ["websocket", "弱網"]);
	assert.equal(rows[0].lastMatch, 18);
	assert.equal(rows[2].ambiguous, true);
	assert.doesNotMatch(JSON.stringify(rows), /confidential|bash/);
});
it("ignores unrelated work and rewards repeated assignments, not repeated words", () => {
	const terms = termsOf("ACP");
	const a = experience(agent, terms, false);
	const b = experience(agent, terms, false);
	a.task("macports", 1);
	assert.deepEqual(rank([a.result]), []);
	a.task("acp acp acp", 7);
	a.report("ACP", 9);
	b.task("ACP", 1);
	b.report("acp", 2);
	b.task("ACP", 3);
	b.report("ACP", 4);
	assert.equal(rank([a.result, b.result])[0], b.result);
});

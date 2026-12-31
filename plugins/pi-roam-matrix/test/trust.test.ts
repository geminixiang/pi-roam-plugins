import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { portal } from "../trust.ts";
import { policy } from "../trust-store.ts";
import { allowlist, expand } from "../scope.ts";
import { empty, route } from "../routing.ts";
import { subscription } from "../subscription-server.ts";
const config = { team: "TTEST", login: "TTEST-UTEST", name: "demo", user: "@owner:matrix.localhost" };
const bot = "@slackbot:matrix.localhost";
const source = {
	id: "!a:matrix.localhost",
	membership: "invite",
	inviter: bot,
	sender: bot,
	bot,
	protocol: "slackgo",
	team: config.team,
	channel: "TTEST-C123",
	label: "#ops",
	kind: "",
};
test("trust is local, explicit, owner-only and tied to the exact Slack team and login", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "matrix-policy-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const file = join(dir, "config");
	assert.equal(await policy(file), null);
	await writeFile(file, JSON.stringify(config), { mode: 0o600 });
	assert.deepEqual(await policy(file), config);
	await chmod(file, 0o644);
	await assert.rejects(policy(file));
	await chmod(file, 0o600);
	await writeFile(file, JSON.stringify({ ...config, team: "TOTHER" }));
	await assert.rejects(policy(file));
});
test("auto-join accepts only a matching local Slack portal, never management or spaces", () => {
	assert.equal(portal(source, config)?.label, "#ops");
	for (const patch of [
		{ sender: "untrusted" },
		{ bot: "other" },
		{ inviter: "other" },
		{ membership: "leave" },
		{ team: "TOTHER" },
		{ protocol: "other" },
		{ channel: "TOTHER-C123" },
		{ kind: "space" },
		{ id: "!other:remote" },
	])
		assert.equal(portal({ ...source, ...patch }, config), undefined);
});
test("a single workspace rule expands to new rooms; mentions and DM filters stay independent", () => {
	const first = portal(source, config)!;
	const added = portal({ ...source, id: "!dm:matrix.localhost", channel: "TTEST-D123" }, config)!;
	const t = { account: "one", name: "demo", rooms: [first] };
	const [all, dms] = allowlist(t, "session");
	const q = empty();
	q.rules = [
		subscription("session", "main", all, { room: all.room, mentioned: true }),
		subscription("session", "main", dms, { room: dms.room }),
	];
	const events = [first, added].flatMap((r) =>
		[false, true].map((mentioned) => ({ room: r.id, id: "$" + r.id + mentioned, mentioned, body: "message" })),
	);
	const permits = () => [
		...allowlist(t, "session"),
		...allowlist({ ...t, account: "other", rooms: [{ ...first, id: "!excluded:matrix.localhost" }] }, "session"),
	];
	assert.equal(expand(q.rules, permits()).length, 1);
	t.rooms.push(added);
	const rules = expand(q.rules, permits());
	assert.equal(rules.length, 3);
	assert.equal(route(q, rules, events).length, 1);
	assert.equal(q.items.length, 3);
	assert.equal(q.items.filter((d) => d.room === added.id).length, 2);
	assert.deepEqual(route(q, rules, events), []);
});

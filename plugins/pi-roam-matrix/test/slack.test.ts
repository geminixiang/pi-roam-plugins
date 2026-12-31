import { test } from "node:test";
import assert from "node:assert/strict";
import { slackFlow, type Answer } from "../slack-flow.ts";
const step = (name: string, id: string, options: string[] = []): Answer => ({
	login_id: "sample",
	type: "user_input",
	step_id: "fi.mau.slack.login." + name,
	user_input: { fields: [{ id, options }] },
});
const email = step("enter_email", "email");
function fixture(...answers: Answer[]) {
	const calls: string[] = [];
	const f = slackFlow(async (route) => {
		calls.push(route);
		return answers.shift() ?? {};
	});
	return {
		calls,
		start: () => f.change({ action: "start", step: "", value: "" }),
		send: (name: string, value: string) => f.change({ action: "submit", step: name, consent: true, value }),
	};
}
test("CAPTCHA or SSO stops the flow and cancels without returning web content", async () => {
	for (const type of ["email_captcha", "workspace_browser"]) {
		const f = fixture(email, { type: "cookies", step_id: "fi.mau.slack.login." + type });
		await f.start();
		const reply = await f.send("enter_email", "tester@example.invalid");
		assert.equal(reply.step, "blocked");
		assert.equal(f.calls.at(-1), "login/cancel/sample");
		assert.ok(!JSON.stringify(reply).includes("tester"));
	}
});
test("email, workspace and MFA advance only with valid input and return account status", async () => {
	const f = fixture(
		email,
		step("enter_email_code", "code"),
		step("select_workspace", "workspace", ["demo"]),
		step("two_factor", "two_factor_code"),
		{ type: "complete" },
		{ logins: [{ name: "demo", state: { state_event: "CONNECTED" } }] },
	);
	assert.equal((await f.start()).step, "enter_email");
	await f.send("enter_email", "not email");
	assert.equal(f.calls.length, 1);
	await f.send("enter_email", "tester@example.invalid");
	await f.send("enter_email_code", "ABC-123");
	await f.send("select_workspace", "unknown");
	assert.equal(f.calls.length, 3);
	await f.send("select_workspace", "demo");
	assert.deepEqual((await f.send("two_factor", "123456")).accounts, [{ name: "demo", state: "CONNECTED" }]);
	assert.equal(f.calls.at(-1), "whoami");
});
test("no confirmation code leaves Roam without explicit approval", async () => {
	let calls = 0;
	const f = slackFlow(async () => (++calls === 1 ? email : step("enter_email_code", "code")));
	await f.change({ action: "start", value: "", step: "" });
	await f.change({ action: "submit", value: "a@example.invalid", step: "enter_email" });
	const r = await f.change({ action: "submit", step: "enter_email_code", value: "ABC-123" });
	assert.equal(calls, 2);
	assert.match(r.status, /權限/);
});

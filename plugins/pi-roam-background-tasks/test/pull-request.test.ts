import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { watchPullRequest } from "../pull-request.ts";

const URL = "https://github.com/acme/app/pull/7";
const LISTENING = "Listening for events.";
const SUITE = '{"type":"com.github.pull_request.check_suite.status.changed.v1"}';
const COMMENT = '{"type":"com.github.pull_request.comment.created.v1"}';
const quiet = "OPEN draft=false conflict=false reviews=0 comments=0";

function watch(streams: readonly (readonly string[])[], answers: readonly string[], end = 8) {
	const folder = mkdtempSync(path.join(tmpdir(), "watch-pr-"));
	try {
		streams.forEach((lines, index) =>
			writeFileSync(path.join(folder, `stream${index + 1}`), `${lines.join("\n")}\n`),
		);
		answers.forEach((answer, index) => writeFileSync(path.join(folder, `view${index + 1}`), `${answer}\n`));
		const gh = path.join(folder, "gh");
		writeFileSync(
			gh,
			`#!/bin/bash
cd '${folder}'
kind=view; [ "$1" = event ] && kind=stream
n=$(( $(cat $kind.count 2>/dev/null || echo 0) + 1 )); echo $n > $kind.count
[ -f $kind$n ] || exit 1
cat $kind$n
[ $kind = view ] || exit ${end}
`,
		);
		chmodSync(gh, 0o755);
		const { status, stdout } = spawnSync("bash", ["-c", watchPullRequest(URL)], {
			encoding: "utf8",
			timeout: 10_000,
			env: { ...process.env, PATH: `${folder}:${process.env.PATH}` },
		});
		return { status, stdout, reads: Number(readFileSync(path.join(folder, "view.count"), "utf8")) };
	} finally {
		rmSync(folder, { recursive: true });
	}
}

it("waits for every check and reads the pull request once per signal", () => {
	const { status, stdout, reads } = watch(
		[[LISTENING, "Changes made before this point are not reported; read the current state now.", SUITE, SUITE]],
		[`2|0|abc|${quiet}`, `1|1|abc|${quiet}`, `0|1|abc|${quiet}`],
	);
	assert.equal(status, 0);
	assert.match(stdout, /Checks finished: failed=1 head=abc/);
	assert.equal(reads, 3);
});

it("does not report checks that had finished before the watch began", () => {
	const { stdout } = watch(
		[[LISTENING, COMMENT]],
		[`0|0|abc|${quiet}`, `0|0|abc|${quiet.replace("comments=0", "comments=1")}`],
	);
	assert.doesNotMatch(stdout, /Checks finished/);
	assert.match(stdout, /Pull request changed[^]*now: .*comments=1/);
});

it("finds a change missed while disconnected when it listens again", () => {
	const { status, stdout } = watch(
		[[LISTENING, "Timed out waiting for events."], [LISTENING]],
		[`0|0|abc|${quiet}`, `0|0|abc|${quiet.replace("OPEN", "MERGED")}`],
	);
	assert.equal(status, 0);
	assert.match(stdout, /now: MERGED/);
	assert.doesNotMatch(stdout, /Timed out waiting/);
});

it("stops listening once it has an answer", () => {
	const folder = mkdtempSync(path.join(tmpdir(), "watch-pr-"));
	try {
		const gh = path.join(folder, "gh");
		writeFileSync(
			gh,
			`#!/bin/bash
cd '${folder}'
if [ "$1" = event ]; then trap 'touch stopped; exit 0' TERM; echo '${LISTENING}'; echo '${SUITE}'; while :; do sleep 0.1; done; fi
echo '0|0|abc|${quiet}'
`,
		);
		chmodSync(gh, 0o755);
		const { status } = spawnSync("bash", ["-c", watchPullRequest(URL)], {
			timeout: 10_000,
			env: { ...process.env, PATH: `${folder}:${process.env.PATH}` },
		});
		assert.equal(status, 0);
		spawnSync("sleep", ["0.5"]);
		assert.ok(existsSync(path.join(folder, "stopped")));
	} finally {
		rmSync(folder, { recursive: true });
	}
});

it("fails with the reason when events are unavailable", () => {
	const { status, stdout } = watch([[LISTENING, "HTTP 403"]], [`0|0|abc|${quiet}`], 1);
	assert.equal(status, 1);
	assert.match(stdout, /HTTP 403[^]*exit 1/);
});

it("accepts only a pull request address", () => {
	for (const url of ["https://github.com/a/b/issues/1", `${URL}'; id; '`, "https://ghe.com/a/b/pull/1", `${URL}\nid`])
		assert.throws(() => watchPullRequest(url));
});

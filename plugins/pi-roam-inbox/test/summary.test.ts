import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type CloudEvent, isCloudEvent } from "../events/cloud-event.ts";
import { summaryOf } from "../events/summary.ts";

const event = (data: unknown): CloudEvent => ({ specversion: "1.0", source: "github", id: "1", type: "a.b", data });

describe("one shape for every source", () => {
	it("reads the title each producer gives", () => {
		assert.equal(summaryOf(1, event({ title: "A pull request" })).title, "A pull request");
		assert.equal(summaryOf(1, event({ summary: "Job done", content: "Long" })).title, "Job done");
		assert.equal(summaryOf(1, event({ content: "Worker 3: done\nmore" })).title, "Worker 3: done");
	});
	it("shows an event it knows nothing about by its type", () => {
		for (const data of [undefined, null, "text", [], {}, { title: 3 }, { title: " " }])
			assert.equal(summaryOf(1, event(data)).title, "a.b");
	});
	it("links to web pages only", () => {
		assert.equal(summaryOf(1, event({ url: "https://github.com/a/b" })).url, "https://github.com/a/b");
		for (const url of ["javascript:alert(1)", "file:///etc/passwd", "nothing", 3])
			assert.equal(summaryOf(1, event({ url })).url, "");
	});
});

it("takes nothing that is no CloudEvent", () => {
	assert.ok(isCloudEvent(event({})));
	for (const other of [
		null,
		[],
		{},
		{ ...event({}), specversion: "0.3" },
		{ ...event({}), id: "" },
		{ ...event({}), time: 3 },
	])
		assert.ok(!isCloudEvent(other));
});

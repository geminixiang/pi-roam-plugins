import assert from "node:assert/strict";
import { it } from "node:test";
import { responsesUrl } from "../config.ts";
import { searchWeb } from "../responses.ts";

const endpoint = responsesUrl("https://proxy.example/v1/");
const config = { endpoint, model: "search-model", apiKey: "proxy-key" };
const signal = new AbortController().signal;

function eventStream(...events: object[]) {
	return new Response(events.map((event) => `data: ${JSON.stringify(event)}\r\n\r\n`).join(""));
}

it("calls the configured Responses endpoint and collects reported sources", async () => {
	const result = await searchWeb(config, " Pi Roam? ", signal, async (url, options) => {
		assert.ok(url instanceof URL);
		assert.equal(url.href, "https://proxy.example/v1/responses");
		assert.equal(options?.redirect, "error");
		assert.equal(new Headers(options.headers).get("authorization"), "Bearer proxy-key");
		assert.ok(typeof options.body === "string");
		assert.match(options.body, /"tools":\[\{"type":"web_search"\}\]/);
		return eventStream(
			{ type: "response.output_text.delta", delta: "Pi Roam" },
			{
				type: "response.completed",
				response: {
					output: [
						{
							type: "web_search_call",
							status: "completed",
							action: { sources: [{ url: "https://pi.dev/roam" }] },
						},
						{
							type: "message",
							content: [
								{
									type: "output_text",
									text: "Pi Roam",
									annotations: [
										{ url: "https://pi.dev/roam", title: "Pi Roam" },
										{ url: "javascript:alert(1)" },
									],
								},
							],
						},
					],
				},
			},
		);
	});
	assert.deepEqual(result, {
		model: "search-model",
		text: "Pi Roam",
		sources: [{ url: "https://pi.dev/roam", title: "Pi Roam" }],
	});
});

it("rejects a model answer when the proxy never ran the search tool", async () => {
	await assert.rejects(
		searchWeb(config, "Pi Roam", signal, async () =>
			eventStream({ type: "response.output_text.delta", delta: "Unverified" }, { type: "response.completed" }),
		),
		/native web search/,
	);
});

it("rejects a dropped stream instead of returning partial text", async () => {
	await assert.rejects(
		searchWeb(config, "Pi Roam", signal, async () =>
			eventStream(
				{ type: "response.web_search_call.completed" },
				{ type: "response.output_text.delta", delta: "Partial" },
			),
		),
		/completed native web search/,
	);
});

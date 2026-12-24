import assert from "node:assert/strict";
import { it } from "node:test";
import { LOGOS } from "../catalog/logos.ts";
import { addressOf, SERVICE_IDS, SERVICES } from "../catalog/services.ts";

it("lists every service once, reached over https, with a logo", () => {
	assert.deepEqual(
		SERVICES.map(({ id }) => id),
		[...SERVICE_IDS],
	);
	assert.equal(new Set(SERVICES.map(({ url }) => addressOf(url))).size, SERVICES.length);
	for (const { id, url } of SERVICES) {
		assert.equal(new URL(url).protocol, "https:", id);
		assert.match(LOGOS[id], /^[Mm][\d\s.,a-zA-Z-]+$/, id);
	}
});

it("knows a server by its address, with or without a slash at the end", () => {
	assert.equal(addressOf("https://mcp.stripe.com"), addressOf("https://mcp.stripe.com/"));
	assert.equal(addressOf("https://mcp.linear.app/mcp/"), addressOf("https://mcp.linear.app/mcp"));
	assert.notEqual(addressOf("https://mcp.linear.app/mcp"), addressOf("https://mcp.linear.app/sse"));
});

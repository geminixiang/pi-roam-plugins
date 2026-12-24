import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export function record(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}

async function readConfig(dir: string, name: string) {
	try {
		return record(JSON.parse(await readFile(join(dir, name), "utf8")));
	} catch {
		throw new Error(`Web Search needs a readable ${name} in the Pi coding agent directory.`);
	}
}

export function responsesUrl(base: string): URL {
	const endpoint = URL.parse(base);
	if (
		!endpoint ||
		!["https:", "http:"].includes(endpoint.protocol) ||
		endpoint.username ||
		endpoint.password ||
		endpoint.search ||
		endpoint.hash
	) {
		throw new Error("Invalid CLIProxyAPI base URL.");
	}
	const path = endpoint.pathname.replace(/\/+$/, "");
	if (path.endsWith("/responses")) endpoint.pathname = path;
	else if (path.endsWith("/backend-api")) endpoint.pathname = `${path}/codex/responses`;
	else if (path.endsWith("/v1") || path.endsWith("/codex")) endpoint.pathname = `${path}/responses`;
	else endpoint.pathname = `${path}/v1/responses`;
	return endpoint;
}

export async function searchConfig(dir = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent")) {
	const [{ baseUrl, apiKey }, { searchModel }] = await Promise.all([
		readConfig(dir, "cliproxyapi.json"),
		readConfig(dir, "cliproxyapi-websearch.json"),
	]);
	if (
		typeof baseUrl !== "string" ||
		typeof apiKey !== "string" ||
		!apiKey.trim() ||
		typeof searchModel !== "string" ||
		!searchModel.trim()
	) {
		throw new Error("Web Search needs a CLIProxyAPI URL, API key and search model.");
	}
	return { endpoint: responsesUrl(baseUrl), apiKey: apiKey.trim(), model: searchModel.trim() };
}

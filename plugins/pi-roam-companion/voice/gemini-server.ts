import { setup } from "./gemini-setup.ts";
import type { Authorize } from "./types.ts";
export const authorize: Authorize = async (key) => {
	const failure = new Error("Gemini Live authorization failed.");
	if (!key.trim()) throw failure;
	try {
		const response = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
			method: "POST",
			headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
			redirect: "error",
			signal: AbortSignal.timeout(10_000),
			body: JSON.stringify({ uses: 1, bidiGenerateContentSetup: setup }),
		});
		if (!response.ok) throw failure;
		const { name } = await response.json();
		if (typeof name !== "string" || !/^auth_tokens\/[^\s]+$/.test(name) || name.includes(key.trim())) throw failure;
		return name;
	} catch {
		throw failure;
	}
};

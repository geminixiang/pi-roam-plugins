import type { Authorize } from "./types.ts";

export const authorize: Authorize = async (key) => {
	const failure = new Error("Grok voice authorization failed.");
	if (!key.trim()) throw failure;
	try {
		const response = await fetch("https://api.grok.com/v1/realtime/client_secrets", {
			method: "POST",
			headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
			body: JSON.stringify({ expires_after: { seconds: 60 } }),
			redirect: "error",
			signal: AbortSignal.timeout(10000),
		});
		if (!response.ok) throw failure;
		const { value } = await response.json();
		if (typeof value !== "string" || !/^[-A-Za-z0-9._~]+$/.test(value) || value === key.trim()) throw failure;
		return value;
	} catch {
		throw failure;
	}
};

import { instructions } from "./prompt.ts";
import type { Authorize } from "./types.ts";

const setup = {
	model: "models/gemini-live-1",
	generationConfig: {
		responseModalities: ["AUDIO"],
		speechConfig: { languageCode: "zh-Hant" },
	},
	systemInstruction: { parts: [{ text: instructions }] },
	inputAudioTranscription: {},
	outputAudioTranscription: {},
	contextWindowCompression: { slidingWindow: {} },
	tools: [
		{
			functionDeclarations: [
				{
					name: "relay",
					behavior: "NON_BLOCKING",
					description:
						"只有使用者明確交辦時，才將完整訊息傳給當前 Pi Roam Agent 一次。等待期間可繼續對話，不要重送。",
					parameters: { type: "OBJECT", properties: { message: { type: "STRING" } }, required: ["message"] },
				},
			],
		},
	],
};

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

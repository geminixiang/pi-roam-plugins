import { instructions } from "./prompt.ts";
export const toolName = "ask_pi_roam_agent";
export const setup = {
	model: "models/gemini-live-1",
	generationConfig: {
		responseModalities: ["AUDIO"],
	},
	systemInstruction: {
		parts: [
			{
				text:
					instructions +
					`
你有一個真實的傳話工具 ${toolName}。使用者說「幫我問 Pi 剛才改了什麼」時，直接呼叫 ${toolName}，message 是「剛才改了什麼？」。使用者說「測試你跟 Pi 的連線」時也要呼叫工具，請對方只回答「有收到」，不可自己假裝收到。`,
			},
		],
	},
	inputAudioTranscription: {},
	outputAudioTranscription: {},
	contextWindowCompression: { slidingWindow: {} },
	tools: [
		{
			functionDeclarations: [
				{
					name: toolName,
					behavior: "NON_BLOCKING",
					description:
						"將使用者的問題、訊息或工作交給目前對話的 Pi Roam 主 Agent，取得它的實際回答。詢問文字對話、目前進度或測試連線時都使用此工具。",
					parameters: { type: "OBJECT", properties: { message: { type: "STRING" } }, required: ["message"] },
				},
			],
		},
	],
};

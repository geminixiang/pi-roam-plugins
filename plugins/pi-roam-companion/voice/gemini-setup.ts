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
你有一個真實的傳話工具 ${toolName}。使用者說「幫我問 Pi 剛才改了什麼」時，直接呼叫 ${toolName}，target 是「Pi」，message 是「剛才改了什麼？」。使用者說「問狐狸進度，不要部署」時，target 是「狐狸」，message 是「進度如何？不要部署。」。使用者說「測試你跟 Pi 的連線」時也要呼叫工具，請對方只回答「有收到」，不可自己假裝收到。`,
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
					description: "將使用者的問題、訊息或工作轉交給指定的 Pi Roam Agent，取得實際回覆。每次發話只轉交一次。",
					parameters: {
						type: "OBJECT",
						properties: {
							target: {
								type: "STRING",
								description:
									"使用者說出的收件稱呼原文（例如狐狸、小熊、阿橘、House），不可自行選擇、翻譯或改名。未點名填 Pi（通話起始對象）；明確指剛才那個、他時填 last。",
							},
							message: { type: "STRING", description: "要轉達的完整意思，保留所有限制與否定語句。" },
						},
						required: ["target", "message"],
					},
				},
			],
		},
	],
};

export const relayTool = {
	type: "function",
	name: "relay",
	description: "只在使用者明確要求時傳話一次，不得重送。",
	parameters: {
		type: "object",
		properties: {
			target: {
				type: "string",
				description:
					"使用者說的收件稱呼原文，例如狐狸、阿橘、House。未點名填 Pi（起始對象）；明確指『剛才那個』或『他』填 last。",
			},
			message: { type: "string", description: "完整傳達使用者的意思，保留否定語句與所有限制。" },
		},
		required: ["target", "message"],
		additionalProperties: false,
	},
};

export const clarify = "未傳送。請重新詢問使用者要傳給誰、傳什麼，不要自行重送。";
export function relayRequest(event: Record<string, unknown>): { message: string; target: string } | undefined {
	if (event.name !== relayTool.name || typeof event.arguments !== "string") return;
	try {
		const { message, target } = JSON.parse(event.arguments);
		if (typeof message === "string" && message.trim() && typeof target === "string" && target.trim())
			return { message, target };
	} catch {
		return;
	}
}

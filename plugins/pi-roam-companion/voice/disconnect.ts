export function reasonFor(code: number, reason: string) {
	if (/quota|resource.exhausted|rate.limit/i.test(reason)) return "voiceQuota";
	if (/language.code|languageCode|BCP-?47|unsupported language/i.test(reason)) return "voiceLanguage";
	if (/inactivit/i.test(reason)) return "voiceInactive";
	if (/location|geograph|region|country/i.test(reason)) return "voiceRegion";
	if (/model.*(?:not found|not supported|unavailable|access|not enabled)/i.test(reason)) return "voiceModel";
	if (/authentication|unauthenticated|credential|token.*(?:invalid|expired)|(?:invalid|expired).*token/i.test(reason))
		return "voiceToken";
	switch (code) {
		case 1000:
			return "voiceEnded";
		case 1006:
			return "voiceTransport";
		case 1007:
			return "voicePayload";
		case 1008:
			return "voicePolicy";
		case 1011:
			return "voiceService";
		default:
			return "voiceClosed";
	}
}
export type Disconnect = { code: number; opened: boolean; reason: ReturnType<typeof reasonFor> };

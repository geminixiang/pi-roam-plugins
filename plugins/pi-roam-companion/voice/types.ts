import type { Disconnect } from "./disconnect.ts";
export const models = {
	gemini: "Gemini Live 1",
	openai: "GPT-Live 1.2",
	grok: "Grok Voice 3.0",
	qwen: "Qwen 3.8 Omni Flash Realtime",
} as const;
export type Vendor = keyof typeof models;
export type Offer = { text: string; send: () => Promise<void> };
export type Call = {
	stream: MediaStream;
	offer?: (item: Offer | undefined) => void;
	signal: AbortSignal;
	authorize: (offer: string) => Promise<string>;
	ready: () => void;
	caption: (speaker: "user" | "assistant", delta: string) => void;
	relay: (id: string, message: string, target?: string) => Promise<string>;
	fail: (message: string) => void;
	closed: (info: Disconnect) => void;
};
export type Connect = (call: Call) => Promise<void>;
export type Authorize = (key: string, workspace: string, offer: string) => Promise<string>;

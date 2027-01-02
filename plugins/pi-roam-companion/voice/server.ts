import { invalid, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { Voice } from "./contract.ts";
import { voiceKeys, serveVoiceKeys } from "./keys.ts";
import { serveRelay, relay, voiceMain } from "./relay.ts";
import { authorize as gemini } from "./gemini-server.ts";
import { authorize as openai } from "./openai-server.ts";
import { authorize as grok } from "./grok-server.ts";
import { authorize as qwen } from "./qwen-server.ts";
const authorize = { gemini, openai, grok, qwen };
export function serveVoice(host: FacetHost<PiRoamPrincipal>) {
	serveVoiceKeys(host);
	serveRelay(host);
	host.serve(
		Voice,
		({ session }, _principal, _grant, self) => {
			const keys = voiceKeys(self);
			return {
				status: (_args, ctx) => keys.status(ctx),
				save: async ({ vendor, key, workspace }, ctx) => {
					if (key && (!key.trim() || /\s/.test(key.trim()))) throw invalid("args", "Invalid API key.");
					if (key && vendor === "qwen" && !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(workspace.trim()))
						throw invalid("args", "Invalid Qwen workspace ID.");
					await keys.save(vendor, key, workspace, ctx);
					return keys.status(ctx);
				},
				authorize: async ({ vendor, offer }, ctx) => {
					await voiceMain(session, ctx);
					const { key, workspace } = await keys.read(vendor, ctx);
					ctx.abortSignal?.throwIfAborted();
					try {
						return await authorize[vendor](key, workspace, offer);
					} catch {
						throw invalid(
							"args",
							"Voice service connection failed. Check your API key, billing and model access.",
						);
					}
				},
				relay: ({ requestId, message }, ctx) => relay(session, requestId, message, ctx),
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}

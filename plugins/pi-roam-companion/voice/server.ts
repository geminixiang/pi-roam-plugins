import {
	invalid,
	type Ctx,
	type FacetHost,
	type FacetSelf,
	type Implementation,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { pcmPath, pcmSource } from "./pcm.ts";
import { Http, admitOwner } from "@earendil-works/pi-roam/v1/server";
import { Voice, VoiceHub } from "./contract.ts";
import { voiceKeys, serveVoiceKeys } from "./keys.ts";
import { serveRelay, relay, voiceMain } from "./relay.ts";
import { authorize as gemini } from "./gemini-server.ts";
import { authorize as openai } from "./openai-server.ts";
import { authorize as grok } from "./grok-server.ts";
import { authorize as qwen } from "./qwen-server.ts";

const authorize = { gemini, openai, grok, qwen };
const ownerOnly = { admit: admitOwner, untraced: true } as const;

function account(
	keys: ReturnType<typeof voiceKeys>,
	session?: SessionId,
): Omit<Implementation<typeof Voice, Ctx<PiRoamPrincipal>>, "relay"> {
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
			if (session !== undefined) await voiceMain(session, ctx);
			const { key, workspace } = await keys.read(vendor, ctx);
			ctx.abortSignal?.throwIfAborted();
			try {
				return await authorize[vendor](key, workspace, offer);
			} catch {
				throw invalid("args", "Voice service connection failed. Check your API key, billing and model access.");
			}
		},
	};
}

export function serveVoice(host: FacetHost<PiRoamPrincipal>, facet: FacetSelf) {
	facet.contribute(Http, {
		scripts: [pcmPath],
		csp: { "connect-src": ["wss://generativelanguage.googleapis.com", "wss://api.grok.com"] },
		routes: {
			[`GET ${pcmPath}`]: {
				public: true,
				handler: async () => ({
					kind: "bytes",
					mime: "text/javascript",
					size: pcmSource.byteLength,
					read: async (offset, length) => pcmSource.subarray(offset, offset + length),
				}),
			},
		},
	});
	serveVoiceKeys(host);
	serveRelay(host);
	host.serve(
		Voice,
		({ session }, _principal, _grant, self) => ({
			...account(voiceKeys(self), session),
			relay: ({ requestId, message }, ctx) => relay(session, requestId, message, ctx),
		}),
		ownerOnly,
	);
	host.serve(
		VoiceHub,
		(_params, _principal, _grant, self) => ({
			...account(voiceKeys(self)),
			relay: ({ session, requestId, message }, ctx) => relay(session, requestId, message, ctx),
		}),
		ownerOnly,
	);
}

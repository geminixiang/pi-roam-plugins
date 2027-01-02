import {
	type Ctx,
	type FacetHost,
	forbidden,
	method,
	NO_THING,
	obj,
	PersonId,
	type PiRoamPrincipal,
	SessionId,
	ShareList,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { companionPlugin } from "../plugin.ts";
import { voiceInput, VoiceTurn } from "./relay-contract.ts";

const VoiceRoute = companionPlugin.local("voice-route", {
	version: 1,
	params: { session: SessionId, person: PersonId },
	members: { main: method(obj({}), ConversationKey), ask: method(obj(voiceInput), str()) },
});

const denied = () => forbidden("Voice requires the owner's unshared main conversation.");

export function serveRelay(host: FacetHost<PiRoamPrincipal>) {
	host.serve(
		VoiceRoute,
		({ session, person }) => {
			const key = callerKey({ kind: "person", person, name: "" });
			async function main(ctx: Ctx<PiRoamPrincipal>) {
				if ((await (await ctx.get(Things, {})).owner({}, ctx)) !== person) throw denied();
				const access = await ctx.get(SessionAccess, { session, callerKey: key });
				const thing = access.answer.value?.agentThing;
				if (!thing) throw denied();
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
				await Promise.all(
					[NO_THING, thing].map(async (id) => {
						const list = await ctx.get(ShareList, { workspace: session, thing: id });
						const { rows, moreAfter } = await until(list.list, () => true, ctx);
						if (moreAfter || !rows.some((r) => r.owner && r.party.kind === "person" && r.party.person === person))
							throw denied();
						for (const { party } of rows) {
							if (party.kind === "person" && party.person === person) continue;
							if (party.kind === "agent" && party.session === session) continue;
							throw denied();
						}
					}),
				);
				const grant = access.answer.value;
				if (
					grant?.agentThing !== thing ||
					!grant.ticks.includes("read") ||
					!grant.ticks.includes("send") ||
					!agent.main.value
				)
					throw denied();
				return agent.main.value;
			}
			return {
				main: (_, ctx) => main(ctx),
				ask: async (args, ctx) => {
					const worker = await ctx.get(VoiceTurn, { session });
					if ((await main(ctx)) !== args.conversation) throw denied();
					const answer = await worker.ask(args, ctx);
					if ((await main(ctx)) !== args.conversation) throw denied();
					return answer;
				},
			};
		},
		{ untraced: true },
	);
}

function route(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	if (ctx.principal?.kind !== "person") throw denied();
	return ctx.get(VoiceRoute, { session, person: ctx.principal.person });
}

export async function voiceMain(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<ConversationKey> {
	return (await route(session, ctx)).main({}, ctx);
}

export async function relay(
	session: SessionId,
	requestId: string,
	message: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<string> {
	if (!message.trim()) throw forbidden("Voice needs a message.");
	const target = await route(session, ctx);
	const conversation = await target.main({}, ctx);
	return target.ask({ conversation, requestId, message }, ctx);
}

import { conversationId, conversationKey, type ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type Context,
	allow,
	AssistantEntry,
	constant,
	defineFacet,
	deny,
	invalid,
	until,
} from "@earendil-works/pi-roam/v1";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Reader } from "./brief/reader-contract.ts";

const SERVER = allow({});
const NOT_SERVER = deny("inbox: only the server asks the reader");

export default defineFacet((host) => {
	host.serve(
		Reader,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const turn = async (
				{
					provider,
					model,
					instructions,
					input,
					requestId,
					conversation: key,
				}: {
					provider: string;
					model: string;
					instructions: string;
					input: string;
					requestId: string;
					conversation?: ConversationKey;
				},
				ctx: Context,
			) => {
				const open = await until(harness, (value) => value !== undefined, ctx);
				if (open === undefined) throw invalid("args", "inbox: the reader's session is not open");
				await open.ready(ctx);
				const conversation = key
					? await open.durable.conversation(conversationId(key), ctx)
					: await open.durable.createConversation(
							{
								ownership: { kind: "ownerless" },
								agent: {
									model: { provider, modelId: model },
									thinkingLevel: "low",
									compaction: { enabled: false },
									extensions: [],
									tools: [],
									modelTools: [],
									instructions,
								},
							},
							ctx,
						);
				if (!conversation) throw invalid("args", "Reader conversation missing");
				const { tools, model: selected, instructions: known } = await conversation.agent(ctx);
				if (key && (selected?.provider !== provider || selected.modelId !== model || known !== instructions))
					throw invalid("args", "Reader conversation changed");
				if (tools.length > 0) throw invalid("args", "inbox: the reader must have no tools");
				const sent = await conversation.submit({ type: "input", content: input, requestId }, ctx);
				const { status } = await sent.wait(ctx);
				if (status !== "done") throw invalid("args", "inbox: the model gave no answer");
				const { items } = await conversation.entries({ order: "descending" }, 5, undefined, ctx);
				const last = items.find(({ kind }) => kind === AssistantEntry.kind)?.model?.[0];
				if (last?.role !== "assistant") throw invalid("args", "inbox: the model gave no answer");
				return {
					conversation: conversationKey(conversation.id),
					tokens: last.usage.input + last.usage.cacheRead + last.usage.cacheWrite + last.usage.output,
					answer: last.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(""),
				};
			};
			return { turn, ask: async (args, ctx) => ({ answer: (await turn(args, ctx)).answer }) };
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER) },
	);
});

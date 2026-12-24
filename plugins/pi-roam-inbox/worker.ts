import { allow, AssistantEntry, constant, defineFacet, deny, invalid, until } from "@earendil-works/pi-roam/v1";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Reader } from "./brief/reader-contract.ts";

const SERVER = allow({});
const NOT_SERVER = deny("inbox: only the server asks the reader");

export default defineFacet((host) => {
	host.serve(
		Reader,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			return {
				ask: async ({ provider, model, instructions, input, requestId }, ctx) => {
					const open = await until(harness, (value) => value !== undefined, ctx);
					if (open === undefined) throw invalid("args", "inbox: the reader's session is not open");
					await open.ready(ctx);
					const conversation = await open.durable.createConversation(
						{
							ownership: { kind: "ownerless" },
							agent: {
								model: { provider, modelId: model },
								thinkingLevel: "low",
								extensions: [],
								tools: [],
								modelTools: [],
								instructions,
							},
						},
						ctx,
					);
					const { tools } = await conversation.agent(ctx);
					if (tools.length > 0) throw invalid("args", "inbox: the reader must have no tools");
					const sent = await conversation.submit({ type: "input", content: input, requestId }, ctx);
					const { status } = await sent.wait(ctx);
					if (status !== "done") throw invalid("args", "inbox: the model gave no answer");
					const { items } = await conversation.entries({ order: "descending" }, 5, undefined, ctx);
					const last = items.find(({ kind }) => kind === AssistantEntry.kind)?.model?.[0];
					if (last?.role !== "assistant") throw invalid("args", "inbox: the model gave no answer");
					return { answer: last.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("") };
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER) },
	);
});

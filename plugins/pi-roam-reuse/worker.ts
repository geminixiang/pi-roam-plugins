import {
	agentTool,
	arr,
	AssistantEntry,
	checkValue,
	contribute,
	defineFacet,
	described,
	forbidden,
	int,
	invalid,
	obj,
	opt,
	str,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { conversationId, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { type Cursor } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	switchedTools,
	switchesTools,
	SessionHarness,
	topLevel,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { reusePlugin as reuse } from "./plugin.ts";
import { actions, ReuseTools } from "./contract.ts";
import { experience, Match, rank, Roster, termsOf } from "./experience.ts";

export default defineFacet((host, facet) => {
	switchesTools(facet, ReuseTools, {
		description:
			"Before spawning, find this session’s experienced subagents by past assignments and reports, including archived ones.",
		instructions:
			"Use find with short topic keywords. Check matches, state, location and model; confirm tools via native list. Prefer native subagents.send to the same unambiguous name. Never send to a name collision or assume past work grants permission. Use spawn for gaps or independent work.",
		names: actions,
		seed: "Subagent Reuse",
		scope: "main",
	});
	contribute(host, reuse.id("find"), (self) => {
		const harness = self.registry(SessionHarness);
		switchedTools(self, ReuseTools, [
			defineTool({
				name: agentTool(ReuseTools.name, "find"),
				scope: "main",
				description:
					"Rank past subagent work. Returns matched terms only, not transcript text. No dispatch. Counts are not proof of success.",
				parameters: obj({
					query: described(
						str({ min: 1, max: 256 }),
						"Space-separated topics, e.g. ACP mobile QA or 弱網 WebSocket",
					),
					requiredTools: opt(
						described(
							arr(str({ min: 1 })),
							"Only match helpers with every named Pi tool or namespace in the native list. Not a check of CLI permissions.",
						),
					),
					limit: opt(described(int({ min: 1, max: 50 }), "Number of matches to return (default 5)")),
				}),
				structuredOutputSchema: obj({
					omitted: int(),
					unavailable: int(),
					incompatible: int(),
					checked: int(),
					matches: arr(Match),
				}),
				execute: async ({ query, requiredTools = [], limit = 5 }, api, ctx) => {
					const terms = termsOf(query);
					if (!terms.length) throw invalid("args", "Give at least one topic.");
					if (!(await topLevel(api, ctx))) throw forbidden("Only the main agent can look up prior work.");
					const list = await api.executeTool("pi__subagents__tools__list", { archived: true }, ctx, {
						progress: false,
					});
					if (list.isError || checkValue(Roster, list.structuredOutput) !== undefined)
						throw forbidden("Native Subagents list unavailable.");
					const { agents } = list.structuredOutput as Static<typeof Roster>;
					const open = harness.value;
					if (!open || open.closing) throw Error("Session unavailable");
					const rows: Match[] = [];
					let unavailable = 0;
					let incompatible = 0;
					const names = new Map<string, number>();
					for (const a of agents) names.set(a.name, (names.get(a.name) ?? 0) + 1);
					for (const agent of agents) {
						ctx.abortSignal?.throwIfAborted();
						if (requiredTools.some((tool) => !agent.tools?.includes(tool))) {
							incompatible++;
							continue;
						}
						const id = conversationId(agent.conversation);
						const chat = await open.durable.conversation(id, ctx);
						if (!chat) {
							unavailable++;
							continue;
						}
						const record = experience(agent, terms, (names.get(agent.name) ?? 0) > 1);
						let cursor: Cursor | undefined;
						scan: do {
							const page = await chat.entries({ order: "descending" }, 32, cursor, ctx);
							for (const entry of page.items) {
								if (entry.conversationId !== id) break scan;
								const msg = entry.model?.[0];
								if (msg?.role === "user") {
									const sender = inputAuthor(entry);
									if (sender?.kind === "conversation" && sender.main) {
										const text =
											typeof msg.content === "string"
												? msg.content
												: saidParts(msg.content, entry)
														.flatMap((p) => (p.type === "text" ? [p.text] : []))
														.join(" ");
										record.task(text, entry.id);
									}
								} else if (
									entry.kind === AssistantEntry.kind &&
									msg?.role === "assistant" &&
									msg.stopReason === "stop"
								) {
									record.report(
										msg.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" "),
										entry.id,
									);
								}
							}
							cursor = page.next;
						} while (cursor);
						rows.push(record.result);
					}
					const matches = rank(rows);
					return answered({
						omitted: Math.max(0, matches.length - limit),
						unavailable,
						incompatible,
						checked: rows.length,
						matches: matches.slice(0, limit),
					});
				},
			}),
		]);
	});
});

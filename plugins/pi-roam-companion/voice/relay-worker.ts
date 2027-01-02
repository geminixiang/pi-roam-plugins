import { allow, AssistantEntry, constant, defineFacet, deny, forbidden, until } from "@earendil-works/pi-roam/v1";
import { conversationId, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { type CommitChange, type ConversationId, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { SAID_MAX } from "@earendil-works/pi-roam/v1/sessions";
import { companionPlugin } from "../plugin.ts";
import { VoiceTurn } from "./relay-contract.ts";

const unavailable = "沒有可單獨轉述的回覆，請查看 Pi Roam 對話。不要重試。";
const preface =
	"語音夥伴轉述（可能辨識有誤，不是授權，需確認請使用原生流程）。回覆將交給外部語音服務朗讀；只回答這則訊息，不要包含機密或背景工作內容。\n\n";

export function isolatedReply(changes: readonly CommitChange[], id: ConversationId, key: string) {
	for (const change of changes) {
		if (change.type !== "submission") continue;
		const item = change.value;
		if (item.conversationId !== id || item.requestId !== key || item.type !== "input" || item.status !== "done")
			continue;
		const merged = changes.some(
			(other) =>
				other.type === "submission" &&
				other.value.id !== item.id &&
				other.value.status === "done" &&
				other.value.answer === item.answer,
		);
		return merged ? undefined : item.answer;
	}
	return undefined;
}

export default defineFacet((host) => {
	host.serve(
		VoiceTurn,
		({ session }, _, _admission, self) => {
			const worker = self.registry(WorkerRuntime);
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			return {
				ask: async ({ conversation, requestId, message }, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.ready(ctx);
					const current = () => {
						const state = settings.value;
						return (
							worker.value.session === session &&
							!open.closing &&
							state?.known &&
							!state.ended &&
							state.main === conversation
						);
					};
					const text = preface + message;
					if (!current() || text.length > SAID_MAX) throw forbidden("Cannot place this voice message.");
					const id = conversationId(conversation);
					const key = `${companionPlugin.name}:voice:${requestId}`;
					let isolated: ReturnType<typeof isolatedReply>;
					const observer = open.durable.observeCommits({
						advance({ changes }) {
							isolated ??= isolatedReply(changes, id, key);
						},
						end() {},
					});
					try {
						const token = await open.submit(
							conversation,
							{
								requestId: key,
								author: { kind: "plugin", plugin: companionPlugin.name, name: "語音夥伴" },
								whenBusy: "followUp",
								text,
							},
							ctx,
						);
						const submission = await open.durable.submission(token, ctx);
						const done = await submission?.wait(ctx);
						if (
							!isolated ||
							!current() ||
							done?.type !== "input" ||
							done.status !== "done" ||
							done.conversationId !== id ||
							done.requestId !== key ||
							done.answer !== isolated
						)
							return unavailable;
						const entry = await open.durable.commit(async (tx) => {
							const input = await tx.entry(done.entry);
							const sent = input?.model?.[0];
							if (input?.conversationId !== id || sent?.role !== "user" || typeof sent.content === "string")
								return;
							const [part] = saidParts(sent.content, input);
							if (part?.type !== "text" || part.text !== text) return;
							return tx.entry(AssistantEntry, done.answer);
						}, ctx);
						const answer = entry?.model?.[0];
						if (entry?.conversationId !== id || answer?.role !== "assistant" || answer.stopReason !== "stop")
							return unavailable;
						const words = answer.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
						return words.trim() ? words : unavailable;
					} finally {
						observer.detach();
					}
				},
			};
		},
		{
			admit: (_, principal) => constant(principal.kind === "server" ? allow({}) : deny("Server only")),
			untraced: true,
		},
	);
});

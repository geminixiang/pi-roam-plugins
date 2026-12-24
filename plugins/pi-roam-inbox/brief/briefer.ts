import {
	type Ctx,
	contribute,
	type FacetHost,
	int,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	sleep,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { Brief, ReaderChoice } from "../contract.ts";
import { type CloudEvent, isCloudEvent, isRecord } from "../events/cloud-event.ts";
import { EventStore } from "../events/store.ts";
import { inboxPlugin } from "../plugin.ts";
import { briefFrom, instructionsFor } from "./brief.ts";
import { loginOnGitHub, readGitHub } from "./github.ts";
import { readThread, threadPath } from "./github-thread.ts";
import { Reader } from "./reader-contract.ts";
import { BriefStore } from "./store.ts";

const LOOK_EVERY_MS = 5_000;
const RETRY_MS = 60_000;
const TRIES = 3;
const LOOKED_AT = 1_000;

type Waiting = { readonly url: string; readonly seq: number; readonly event: CloudEvent };

export const Briefer = inboxPlugin.local("briefer", { version: 1, params: {}, members: { waiting: int() } });

export function newestThreads(rows: readonly { readonly seq: number; readonly event: string }[]): Waiting[] {
	const threads = new Map<string, Waiting>();
	for (const { seq, event } of rows) {
		const kept: unknown = JSON.parse(event);
		if (!isCloudEvent(kept) || kept.source !== "github" || !isRecord(kept.data)) continue;
		const { url } = kept.data;
		if (typeof url !== "string" || threadPath(url) === undefined) continue;
		if ((threads.get(url)?.seq ?? -1) < seq) threads.set(url, { url, seq, event: kept });
	}
	return [...threads.values()];
}

export function serveBriefer(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Briefer, (_params, self) => {
		const events = self.get(EventStore, {});
		const store = self.get(BriefStore, {});
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		const newest = self.liveQuery(events.events.newest, {}, { first: LOOKED_AT });
		const settings = self.liveQuery(store.settings.all, {}, { first: 1 });
		const waiting = self.writable(0);
		const failures = new Map<string, { readonly count: number; readonly at: number }>();
		let login: string | undefined;

		const sessionFor = async ({ provider, model }: ReaderChoice, ctx: Ctx<PiRoamPrincipal>): Promise<SessionId> => {
			const known = settings.value.rows[0]?.session;
			if (known !== undefined && known !== null) return known;
			const { workspace } = await makeWorkspace(
				things,
				SessionWorkspace,
				{
					workspace: await things.pi({}, ctx),
					name: "Inbox reader",
					input: { model: { provider, model, thinking: "low" } as never },
					by: { kind: "plugin", plugin: inboxPlugin.name },
				},
				ctx,
			);
			const session = sessionOf(workspace);
			await store.change({ session }, ctx);
			return session;
		};

		const briefOn = async (
			{ url, event }: Waiting,
			reader: ReaderChoice,
			ctx: Ctx<PiRoamPrincipal>,
		): Promise<Brief> => {
			const signal = ctx.abortSignal;
			login ??= await loginOnGitHub(signal);
			const thread = await readThread(url, readGitHub(signal));
			if (thread === undefined) throw new Error(`no thread at ${url}`);
			const session = await sessionFor(reader, ctx);
			const { answer } = await (
				await ctx.get(Reader, { session })
			).ask(
				{
					...reader,
					instructions: instructionsFor(login, new Date().toISOString().slice(0, 10)),
					input: JSON.stringify(thread),
					requestId: uuidv7(),
				},
				ctx,
			);
			const brief = briefFrom(answer, login);
			if (brief === undefined) throw new Error("the model's answer is no brief");
			return { url, title: thread.title, repo: event.subject ?? "", at: event.time ?? "", ...brief };
		};

		const lookOnce = async (ctx: Ctx<PiRoamPrincipal>) => {
			const reader = settings.value.rows[0]?.reader ?? null;
			const left: Waiting[] = [];
			for (const thread of newestThreads(newest.value.rows)) {
				const { seq } = await store.seqOf({ url: thread.url }, ctx);
				if (seq === undefined || seq < thread.seq) left.push(thread);
			}
			waiting.set(left.length);
			if (reader === null) return;
			for (const thread of left) {
				const key = `${thread.url}:${thread.seq}`;
				const failed = failures.get(key);
				if (failed !== undefined && Date.now() - failed.at < RETRY_MS) continue;
				try {
					await store.keep({ seq: thread.seq, brief: await briefOn(thread, reader, ctx) }, ctx);
					failures.delete(key);
					waiting.set(Math.max(0, waiting.value - 1));
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					const count = (failed?.count ?? 0) + 1;
					failures.set(key, { count, at: Date.now() });
					console.error(`[${inboxPlugin.name}] could not read ${thread.url}:`, error);
					if (count >= TRIES) await store.keep({ seq: thread.seq, brief: unread(thread) }, ctx);
				}
			}
		};

		self.onLive(async (context) => {
			for (;;) {
				try {
					await runtime.value.host.root(lookOnce, context);
				} catch (error) {
					context.abortSignal?.throwIfAborted();
					console.error(`[${inboxPlugin.name}] the inbox could not be read:`, error);
				}
				await sleep(LOOK_EVERY_MS, context);
			}
		});
		return { waiting: self.derive([waiting], ([count]) => count) };
	});
	contribute(host, inboxPlugin.id("keeps-briefing"), (self) => {
		self.get(Briefer, {});
	});
}

function unread({ url, event }: Waiting): Brief {
	const title = isRecord(event.data) && typeof event.data.title === "string" ? event.data.title : url;
	return {
		url,
		title,
		repo: event.subject ?? "",
		at: event.time ?? "",
		turn: "unclear",
		who: "",
		todo: "",
		because: "",
	};
}

// The agents at work, one object for the server's life (`AcpRuns`): held by the plugin itself (`server.ts`), not by the
// pages, so a turn goes on when the last page closes and its end is stored by the server, never over a page's link.
import {
	BACKGROUND_CONTEXT,
	epochNow,
	type FacetHost,
	invalid,
	map,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	reportError,
	str,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AgentRun } from "./agent-run.ts";
import { AcpSessionId, Live, NO_USAGE, Sender } from "./contract.ts";
import { acpPlugin } from "./plugin.ts";
import { programOf } from "./programs.ts";
import { AcpStore } from "./store.ts";

const Of = { session: AcpSessionId };

export const AcpRuns = acpPlugin.local("runs", {
	version: 2,
	params: {},
	members: {
		/** What each session that ran since the server started shows now, by its id. */
		live: map(Live),
		send: method(obj({ ...Of, text: str(), from: opt(Sender) })),
		stop: method(obj(Of)),
		answer: method(obj({ ...Of, ask: str(), answer: str() })),
		setOption: method(obj({ ...Of, option: str(), value: str() })),
		wake: method(obj(Of)),
		close: method(obj(Of)),
	},
});

export function serveRuns(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AcpRuns, (_params, self) => {
		const store = self.get(AcpStore, {});
		const runtime = self.registry(ServerRuntime);
		const live = self.writable<Readonly<Record<string, Live>>>({});
		const runs = new Map<AcpSessionId, Promise<AgentRun>>();
		let ended = false;
		self.open(
			async () => null,
			() => {
				ended = true;
				for (const run of runs.values()) run.then((one) => one.close()).catch(() => {});
			},
		);
		const runOf = (session: AcpSessionId): Promise<AgentRun> => {
			const known = runs.get(session);
			if (known !== undefined) return known;
			const made = (async () => {
				const { row, nextSeq, usage } = await store.read({ session }, BACKGROUND_CONTEXT);
				if (row === undefined) throw invalid("args", `acp: no session ${session}`);
				const { dataDir } = runtime.value;
				return new AgentRun({
					program: () => programOf(row.agent, dataDir),
					folder: row.folder,
					resume: row.agentSession === "" ? undefined : row.agentSession,
					nextSeq,
					usage: usage ?? NO_USAGE,
					now: epochNow,
					changed: (now) => {
						if (!ended) live.set({ ...live.value, [session]: now });
					},
					finished: (items, now) => store.add({ session, items: [...items], usage: now }, BACKGROUND_CONTEXT),
					started: (agentSession) =>
						later("keeping the agent's session", store.started({ session, agentSession }, BACKGROUND_CONTEXT)),
				});
			})();
			runs.set(session, made);
			made.catch(() => runs.delete(session));
			return made;
		};
		return {
			// Cast: read-only here; Chord's map takes it as it is.
			live: self.derive([live], ([by]) => by as Record<string, Live>),
			send: async ({ session, text, from }) => {
				await said((await runOf(session)).send(text, from));
				return null;
			},
			stop: async ({ session }) => {
				await (await runs.get(session))?.stop();
				return null;
			},
			answer: async ({ session, ask, answer }) => {
				const run = await runOf(session);
				await said((async () => run.answer(ask, answer))());
				return null;
			},
			setOption: async ({ session, option, value }) => {
				await said((await runOf(session)).setOption(option, value));
				return null;
			},
			wake: async ({ session }) => {
				await said((await runOf(session)).wake());
				return null;
			},
			close: async ({ session }) => {
				const run = runs.get(session);
				runs.delete(session);
				(await run?.catch(() => undefined))?.close();
				const { [session]: _gone, ...rest } = live.value;
				if (!ended) live.set(rest);
				return null;
			},
		};
	});
}

/** Work nobody waits for: a failure of it is reported. */
function later(what: string, work: Promise<unknown>): void {
	work.catch((error) => reportError(`acp: ${what}`, error, BACKGROUND_CONTEXT));
}

/** An agent's refusal or failure as one the caller reads, in the agent's words. */
async function said(work: Promise<void>): Promise<void> {
	try {
		await work;
	} catch (error) {
		throw invalid("args", error instanceof Error ? error.message : String(error));
	}
}

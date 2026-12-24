import { useSyncExternalStore } from "react";
import { type Listening, listen, type Trouble } from "../listen/microphone.ts";
import { pcm16 } from "../listen/sentences.ts";
import { between } from "../listen/words.ts";

export type Phase = "off" | "starting" | "listening" | "hearing" | "writing";
export type Problem = { readonly kind: Trouble } | { readonly kind: "lost"; readonly why: string };
export type Dictating = {
	readonly composer: string;
	readonly phase: Phase;
	readonly level: number;
	readonly problem: Problem | undefined;
};
export type Transcribe = (audio: string) => Promise<string>;

const OFF: Dictating = { composer: "", phase: "off", level: 0, problem: undefined };
const LEVELS = 8;
const FULL_VOICE = 0.2;

let now = OFF;
let listening: Listening | undefined;
let turn = 0;
const watchers = new Set<() => void>();

function change(next: Partial<Dictating>): void {
	const changed = { ...now, ...next };
	if (changed.phase === now.phase && changed.level === now.level && changed.problem === now.problem) return;
	now = changed;
	for (const watcher of watchers) watcher();
}

function watch(watcher: () => void): () => void {
	watchers.add(watcher);
	return () => watchers.delete(watcher);
}

export function useDictating(composer: string): Dictating {
	const shown = useSyncExternalStore(watch, () => now);
	return shown.composer === composer ? shown : OFF;
}

export function stopDictating(composer: string): void {
	if (now.composer !== composer || now.phase === "off") return;
	const ending = listening;
	listening = undefined;
	turn++;
	ending?.stop();
	change({ phase: "off", level: 0 });
}

export async function startDictating(
	composer: string,
	transcribe: Transcribe,
	insert: (text: string) => void,
): Promise<void> {
	stopDictating(now.composer);
	const mine = ++turn;
	now = { ...OFF, composer };
	change({ phase: "starting" });
	let before = "";
	let waiting = 0;
	let queue = Promise.resolve();
	const quietPhase = () => (waiting > 0 ? "writing" : "listening");
	const begun = await listen(
		({ speaking, level }) => {
			if (mine !== turn) return;
			change({
				phase: speaking ? "hearing" : quietPhase(),
				level: Math.min(LEVELS, Math.round((level / FULL_VOICE) * LEVELS)),
			});
		},
		(samples) => {
			waiting++;
			const audio = base64(pcm16(samples));
			queue = queue.then(async () => {
				try {
					const text = await transcribe(audio);
					if (text !== "") insert(between(before, text) + text);
					if (text !== "") before = text;
				} catch (error) {
					if (now.composer === composer)
						change({ problem: { kind: "lost", why: error instanceof Error ? error.message : String(error) } });
				} finally {
					waiting--;
				}
			});
		},
	);
	if (typeof begun === "string") {
		if (mine === turn) change({ phase: "off", problem: { kind: begun } });
	} else if (mine === turn) {
		listening = begun;
		change({ phase: "listening" });
	} else begun.stop();
}

function base64(bytes: Uint8Array): string {
	let text = "";
	for (let at = 0; at < bytes.length; at += 8_192) text += String.fromCharCode(...bytes.subarray(at, at + 8_192));
	return btoa(text);
}

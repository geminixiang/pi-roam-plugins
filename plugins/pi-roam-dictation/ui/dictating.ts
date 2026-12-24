import { useSyncExternalStore } from "react";
import { type Listening, listen, type Trouble } from "../listen/microphone.ts";
import { pcm16, type Sentence } from "../listen/sentences.ts";
import { between } from "../listen/words.ts";

export type Phase = "off" | "starting" | "listening" | "hearing" | "writing";
export type Problem = { readonly kind: Trouble } | { readonly kind: "lost"; readonly why: string };
export type Dictating = {
	readonly composer: string;
	readonly phase: Phase;
	readonly level: number;
	readonly preview: string;
	readonly problem: Problem | undefined;
};
export type Transcribe = (audio: string) => Promise<string>;

const OFF: Dictating = { composer: "", phase: "off", level: 0, preview: "", problem: undefined };
const LEVELS = 8;
const FULL_VOICE = 0.2;
const PREVIEW_EVERY_MS = 500;

let now = OFF;
let listening: Listening | undefined;
let turn = 0;
const watchers = new Set<() => void>();

function change(next: Partial<Dictating>): void {
	const changed = { ...now, ...next };
	const same =
		changed.phase === now.phase &&
		changed.level === now.level &&
		changed.preview === now.preview &&
		changed.problem === now.problem;
	if (same) return;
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
	change({ phase: "off", level: 0, preview: "" });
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
	let guess: { readonly voice: string; readonly text: Promise<string> } | undefined;
	let guessing = false;
	let guessedAt = 0;
	const quietPhase = () => (waiting > 0 ? "writing" : "listening");
	const preview = (sentence: Sentence) => {
		if (guessing || guess?.voice === sentence.voice) return;
		if (!sentence.resting && Date.now() - guessedAt < PREVIEW_EVERY_MS) return;
		guessing = true;
		const text = transcribe(base64(pcm16(sentence.samples)));
		guess = { voice: sentence.voice, text };
		void text
			.then(
				(said) => {
					if (mine === turn && guess?.voice === sentence.voice) change({ preview: said });
				},
				() => {},
			)
			.finally(() => {
				guessing = false;
				guessedAt = Date.now();
			});
	};
	const begun = await listen(
		({ speaking, level }, soFar) => {
			if (mine !== turn) return;
			change({
				phase: speaking ? "hearing" : quietPhase(),
				level: Math.min(LEVELS, Math.round((level / FULL_VOICE) * LEVELS)),
			});
			const sentence = speaking ? soFar() : undefined;
			if (sentence !== undefined) preview(sentence);
		},
		({ samples, voice }) => {
			waiting++;
			const whole = () => transcribe(base64(pcm16(samples)));
			const text = guess?.voice === voice ? guess.text.catch(whole) : whole();
			text.catch(() => {});
			queue = queue.then(async () => {
				try {
					const said = await text;
					if (said !== "") {
						insert(between(before, said) + said);
						before = said;
					}
				} catch (error) {
					if (now.composer === composer)
						change({ problem: { kind: "lost", why: error instanceof Error ? error.message : String(error) } });
				} finally {
					waiting--;
					if (mine === turn && now.phase !== "hearing") change({ preview: "" });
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

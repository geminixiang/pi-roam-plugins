import { defineFacet, int, invalid, method, nul, obj, str } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { DictationKind, Recognizer } from "./contract.ts";
import { messages } from "./i18n/messages.ts";
import { RATE } from "./listen/sentences.ts";
import { written } from "./listen/words.ts";
import { dictationPlugin } from "./plugin.ts";
import { downloadModel, hasModel, modelPath } from "./recognize/model.ts";
import { wavOf } from "./recognize/wav.ts";
import { Whisper, whisperProgram } from "./recognize/whisper.ts";

const Vocabulary = dictationPlugin.thingValue(DictationKind, "vocabulary", { version: 1, schema: str(), empty: "" });

const Engine = dictationPlugin.local("engine", {
	version: 1,
	params: {},
	members: {
		recognizer: Recognizer,
		percent: int(),
		check: method(obj({}), nul()),
		download: method(obj({}), nul()),
		hear: method(obj({ audio: str(), vocabulary: str() }), obj({ text: str() })),
	},
});

const promptOf = (vocabulary: string) =>
	vocabulary.trim() === "" ? "" : `以下是台灣國語夾英文，常用詞：${vocabulary.trim()}。`;

export default defineFacet((host) => {
	host.serve(Engine, (_params, self) => {
		const { dataDir } = self.registry(ServerRuntime).value;
		const recognizer = self.writable<Recognizer>("noModel");
		const percent = self.writable(0);
		const whisper = self.open(
			async () => new Whisper(modelPath(dataDir)),
			(running) => running.stop(),
		);
		let generation = 0;
		const look = async () => {
			if (recognizer.value === "downloading") return;
			const started = generation;
			const status =
				(await whisperProgram()) === undefined ? "noProgram" : (await hasModel(dataDir)) ? "ready" : "noModel";
			if (started === generation) recognizer.set(status);
		};
		const downloads = new AbortController();
		self.onLive(look);
		self.open(
			async () => downloads,
			(open) => open.abort(),
		);
		return {
			recognizer: self.derive([recognizer], ([now]) => now),
			percent: self.derive([percent], ([now]) => now),
			check: async () => {
				await look();
				if (recognizer.value === "ready") whisper.value.warm();
				return null;
			},
			download: async () => {
				await look();
				if (recognizer.value !== "noModel") return null;
				generation++;
				recognizer.set("downloading");
				percent.set(0);
				void downloadModel(
					dataDir,
					(now) => {
						if (now !== percent.value) percent.set(now);
					},
					downloads.signal,
				).then(
					() => recognizer.set("ready"),
					(error: unknown) => {
						if (downloads.signal.aborted) return;
						console.error(`[${dictationPlugin.name}] the model could not be downloaded:`, error);
						recognizer.set("failed");
					},
				);
				return null;
			},
			hear: async ({ audio, vocabulary }) => {
				const pcm = Buffer.from(audio, "base64");
				const text = await whisper.value.transcribe(wavOf(pcm, RATE), pcm.length / 2 / RATE, promptOf(vocabulary));
				return { text: written(text) };
			},
		};
	});
	thingServer(host, DictationKind, {
		values: [Vocabulary],
		accepts: { 1: { state: { vocabulary: (words) => words } } },
		implement: ({ thing, self }) => {
			const engine = self.get(Engine, {});
			const vocabulary = Vocabulary.at(self, thing);
			return {
				recognizer: () => self.derive([engine.recognizer], ([now]) => now),
				percent: () => self.derive([engine.percent], ([now]) => now),
				vocabulary: () => vocabulary.value,
				check: (_args, ctx) => engine.check({}, ctx),
				download: (_args, ctx) => engine.download({}, ctx),
				setVocabulary: async ({ vocabulary: words }, ctx) => {
					await vocabulary.update(() => words, ctx);
					return null;
				},
				transcribe: async ({ audio }, ctx) => {
					if (engine.recognizer.value !== "ready")
						throw invalid("args", "dictation: no recognizer", { message: messages.message("notReady") });
					return engine.hear({ audio, vocabulary: vocabulary.value.value }, ctx);
				},
			};
		},
	});
});

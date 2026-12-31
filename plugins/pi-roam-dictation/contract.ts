import {
	admin,
	int,
	method,
	nul,
	obj,
	oneOf,
	type Static,
	str,
	viewer,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./i18n/messages.ts";
import { dictationPlugin } from "./plugin.ts";

export const Recognizer = oneOf("noProgram", "noModel", "downloading", "failed", "ready");
export type Recognizer = Static<typeof Recognizer>;

export const DictationKindV1 = dictationPlugin.thing("dictation", {
	version: 1,
	state: { recognizer: Recognizer, percent: int(), vocabulary: str() },
	methods: {
		check: method(obj({}), nul()),
		download: method(obj({}), nul()),
		setVocabulary: method(obj({ vocabulary: str({ max: 2_000 }) }), nul()),
		transcribe: method(obj({ audio: str({ max: 2_000_000 }) }), obj({ text: str() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), for: "people", gives: ["recognizer", "percent"], atLeast: viewer },
		use: {
			label: messages.message("tickUse"),
			for: "people",
			gives: ["read", "vocabulary", "check", "download", "setVocabulary", "transcribe"],
			atLeast: admin,
		},
	},
	seed: { name: "Dictation", input: {} },
});

export const DictationKind = DictationKindV1.evolve((edit) => edit.state("vocabulary", whileFollowed(str())));

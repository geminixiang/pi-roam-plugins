import { IconButton } from "@earendil-works/elanor-react";
import { useAction, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type CSSProperties, useEffect, useRef } from "react";
import { messages } from "../i18n/messages.ts";
import { type Phase, startDictating, stopDictating, useDictating } from "./dictating.ts";
import styles from "./dictation.module.css";
import { DictationSheet } from "./dictation-sheet.tsx";
import { releaseHiddenCaret } from "./hidden-caret.ts";
import { MicrophoneIcon } from "./microphone-icon.tsx";
import { PreviewBubble } from "./preview-bubble.tsx";
import { type Dictation, useDictation } from "./use-dictation.ts";

const SHEET = "dictation";
const SAID = {
	off: "start",
	starting: "stop",
	listening: "stop",
	hearing: "hearing",
	writing: "writing",
} as const satisfies Record<Phase, string>;

export const composerOf = (where: ComposerButtonProps["where"]) => JSON.stringify(where);

export function MicrophoneButton(props: ComposerButtonProps) {
	const dictation = useDictation();
	return dictation === undefined ? null : <Microphone {...props} dictation={dictation} />;
}

function Microphone({ where, insert, dictation }: ComposerButtonProps & { readonly dictation: Dictation }) {
	const { t } = useMessages(messages);
	const composer = composerOf(where);
	const { phase, level, preview } = useDictating(composer);
	const { data, use } = dictation;
	const action = useAction(use);
	const sheet = useSheet();
	const control = useRef<HTMLSpanElement>(null);
	const latest = useRef({ insert, use, action });
	useEffect(() => {
		latest.current = { insert, use, action };
	});
	useEffect(() => () => stopDictating(composer), [composer]);
	const press = () => {
		if (phase !== "off") return stopDictating(composer);
		if (data.recognizer !== "ready") return sheet.open(SHEET);
		void action.overlap((ctx) => use.check({}, ctx));
		void startDictating(
			composer,
			async (audio) => {
				const now = latest.current;
				const answer = await now.action.overlap((ctx) => now.use.transcribe({ audio }, ctx));
				if (answer.kind === "failed") throw new Error(answer.error);
				return answer.kind === "done" ? answer.value.text : "";
			},
			(text) => {
				releaseHiddenCaret(control.current);
				latest.current.insert(text);
			},
		);
	};
	return (
		<span
			className={styles.control}
			data-dictation={phase}
			ref={control}
			style={{ "--dictation-level": level } as CSSProperties}
		>
			<IconButton
				aria-label={t(SAID[phase])}
				aria-pressed={phase !== "off"}
				hierarchy="tertiary"
				onClick={press}
				onContextMenu={(event) => {
					event.preventDefault();
					sheet.open(SHEET);
				}}
				title={t(SAID[phase])}
			>
				{phase === "off" ? <MicrophoneIcon /> : <span className={styles.orb} />}
			</IconButton>
			{preview === "" ? null : <PreviewBubble beside={control} text={preview} />}
			{sheet.isOpen(SHEET) ? <DictationSheet dictation={dictation} onClose={() => sheet.close()} /> : null}
		</span>
	);
}

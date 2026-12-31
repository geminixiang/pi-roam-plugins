import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, RowNote, SheetFrame, useAction, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { DictationKind } from "../contract.ts";
import { messages } from "../i18n/messages.ts";
import styles from "./dictation.module.css";
import type { Dictation } from "./use-dictation.ts";

export function DictationSheet({
	dictation,
	onClose,
}: {
	readonly dictation: Dictation;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { data, use } = dictation;
	const { recognizer, percent } = data;
	const words = useThing(DictationKind, dictation.workspace, dictation.thing, ["vocabulary"]);
	const action = useAction(use);
	return (
		<SheetFrame onClose={onClose} title={t("start")}>
			<div className={styles.sheet} data-dictation-sheet={recognizer}>
				<RowNote>{t("about")}</RowNote>
				<strong>{recognizer === "downloading" ? t("downloading", percent) : t(recognizer)}</strong>
				{recognizer === "noModel" || recognizer === "failed" ? (
					<Button disabled={action.pending} onClick={() => void action.run((ctx) => use.download({}, ctx))}>
						{t(recognizer === "failed" ? "again" : "download")}
					</Button>
				) : null}
				{recognizer === "noProgram" ? (
					<Button disabled={action.pending} onClick={() => void action.run((ctx) => use.check({}, ctx))}>
						{t("again")}
					</Button>
				) : null}
				{words.kind === "ready" ? (
					<Vocabulary
						vocabulary={words.held.data.vocabulary}
						pending={action.pending}
						save={(vocabulary) => void action.run((ctx) => use.setVocabulary({ vocabulary }, ctx))}
					/>
				) : words.kind === "loading" ? (
					<RowNote>{t("loadingWords")}</RowNote>
				) : (
					<ErrorLine text={words.kind === "failed" ? words.error : words.why} />
				)}
				<ErrorLine text={action.error} />
			</div>
		</SheetFrame>
	);
}

function Vocabulary({
	vocabulary,
	pending,
	save,
}: {
	readonly vocabulary: string;
	readonly pending: boolean;
	readonly save: (words: string) => void;
}) {
	const { t } = useMessages(messages);
	const [words, setWords] = useState(vocabulary);
	return (
		<>
			<label className={styles.words}>
				<strong>{t("vocabulary")}</strong>
				<span>{t("vocabularyHint")}</span>
				<textarea
					data-dictation-words=""
					maxLength={2_000}
					onChange={(event) => setWords(event.target.value)}
					rows={3}
					value={words}
				/>
			</label>
			<Button disabled={pending || words === vocabulary} hierarchy="secondary" onClick={() => save(words)}>
				{t(words === vocabulary && words !== "" ? "saved" : "save")}
			</Button>
		</>
	);
}

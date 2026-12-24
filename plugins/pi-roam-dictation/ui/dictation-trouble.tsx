import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "../i18n/messages.ts";
import { useDictating } from "./dictating.ts";
import styles from "./dictation.module.css";
import { composerOf } from "./microphone-button.tsx";

export function DictationTrouble({ where }: ComposerButtonProps) {
	const { t } = useMessages(messages);
	const { problem } = useDictating(composerOf(where));
	if (problem === undefined) return null;
	return (
		<span className={styles.trouble} data-dictation-trouble={problem.kind} role="alert">
			{problem.kind === "lost" ? `${t("lost")} ${problem.why}` : t(problem.kind)}
		</span>
	);
}

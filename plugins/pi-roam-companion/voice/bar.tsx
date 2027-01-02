import { IconButton } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { companionPlugin } from "../plugin.ts";
import { voiceMessages } from "./messages.ts";
import type { PanelProps } from "./panel.tsx";
import styles from "./bar.module.css";

export function VoiceBar({
	name,
	open,
	muted,
	status,
	hangup,
	mute,
}: Pick<PanelProps, "muted" | "status" | "hangup" | "mute"> & { name: string; open: () => void }) {
	const { t } = useMessages(voiceMessages);
	const state = t(
		status === "idle" ? "voiceActive" : status === "connecting" ? "connecting" : muted ? "muted" : "active",
	);
	const label = `${state} · ${name}`;
	const stop = t(status === "idle" ? "dismiss" : "hangup");
	const mic = t(muted ? "unmute" : "mute");
	return (
		<TitleBarItem id={companionPlugin.id("voice-call")}>
			<div className={styles.bar} data-voice-bar={status}>
				<button
					type="button"
					className={styles.show}
					aria-label={label}
					title={label}
					data-voice-expand=""
					onClick={open}
				>
					<span className={styles.dot} data-live={status === "active" && !muted ? "" : undefined} />
					<span className={styles.name}>{name}</span>
				</button>
				{status === "active" ? (
					<IconButton
						hierarchy="tertiary"
						data-voice-bar-mute=""
						aria-pressed={muted}
						title={mic}
						aria-label={mic}
						onClick={mute}
					>
						<svg
							width="18"
							height="18"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							aria-hidden="true"
						>
							<rect x="9" y="2" width="6" height="13" rx="3" />
							<path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3" />
							{muted ? <path d="M2 2l20 20" /> : null}
						</svg>
					</IconButton>
				) : null}
				<IconButton
					hierarchy="tertiary"
					semantic="negative"
					data-voice-bar-end=""
					title={stop}
					aria-label={stop}
					onClick={hangup}
				>
					<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
						{status === "idle" ? (
							<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" />
						) : (
							<path
								fill="currentColor"
								d="M1 12q11-10 22 0v4q0 1-1.5 1L17 15.5q-1-.3-1-1.5v-2.5q-4-1.5-8 0V14q0 1.2-1 1.5L2.5 17Q1 17 1 16Z"
							/>
						)}
					</svg>
				</IconButton>
			</div>
		</TitleBarItem>
	);
}

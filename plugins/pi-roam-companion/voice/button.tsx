import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	SheetFrame,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Voice } from "./contract.ts";
import { voiceMessages } from "./messages.ts";
import { Panel, type PanelProps } from "./panel.tsx";
import type { Vendor } from "./types.ts";
import { begin } from "./call.ts";
import { connect as gemini } from "./gemini.ts";
import { connect as openai } from "./openai.ts";
import { connect as grok } from "./grok.ts";
import { connect as qwen } from "./qwen.ts";

const providers = { gemini, openai, grok, qwen };
const main = ["main"] as const;
const none = [] as const;
export function VoiceButton({ where }: ComposerButtonProps) {
	const me = useMe();
	return me?.kind === "person" && me.owner && where.session ? (
		<MainButton key={where.session} session={where.session} conversation={where.conversation} />
	) : null;
}
function MainButton({
	session,
	conversation,
}: {
	session: SessionId;
	conversation: ComposerButtonProps["where"]["conversation"];
}) {
	const agent = useSessionAgent(session, main);
	const sheet = useSheet();
	const { t } = useMessages(voiceMessages);
	const id = `geminixiang.companion.voice:${session}`;
	if (!conversation || agent.kind !== "ready" || agent.held.data.main !== conversation) return null;
	return (
		<>
			<IconButton
				hierarchy="tertiary"
				data-voice-open=""
				title={t("title")}
				aria-label={t("title")}
				onClick={() => sheet.open(id)}
			>
				<svg
					width="18"
					height="18"
					viewBox="0 0 24 24"
					aria-hidden="true"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
					strokeLinecap="round"
				>
					<path d="M3 10v4m4.5-8v12M12 3v18m4.5-14v10M21 10v4" />
				</svg>
			</IconButton>
			{sheet.isOpen(id) ? (
				<SheetFrame title={t("title")} onClose={() => sheet.close()}>
					<VoiceSheet session={session} />
				</SheetFrame>
			) : null}
		</>
	);
}
function VoiceSheet({ session }: { session: SessionId }) {
	const { t } = useMessages(voiceMessages);
	const held = useHeld(Voice, { session }, none);
	const rpc = held.kind === "ready" ? held.held.plain : undefined;
	const action = useAction(rpc);
	const [vendor, pick] = useState<Vendor>("gemini");
	const [configured, configure] = useState<Vendor[]>();
	const [status, setStatus] = useState<PanelProps["status"]>("idle");
	const [error, setError] = useState("");
	const [captions, setCaptions] = useState<PanelProps["captions"]>([]);
	const [pending, setPending] = useState(0);
	const [muted, setMuted] = useState(false);
	const current = useRef<ReturnType<typeof begin>>(undefined);
	const load = useEffectEvent((api: NonNullable<typeof rpc>) => action.overlap((ctx) => api.status({}, ctx)));
	const [saving, setSaving] = useState(false);
	const onHide = useEffectEvent(() => end());
	useEffect(() => {
		if (!rpc) return;
		let active = true;
		void load(rpc).then((result) => {
			if (active && result.kind === "done") {
				configure(result.value);
				pick(result.value[0] ?? "gemini");
			}
		});
		const close = () => onHide();
		window.addEventListener("pagehide", close);
		return () => {
			active = false;
			window.removeEventListener("pagehide", close);
			current.current?.hangup();
			current.current = undefined;
		};
	}, [rpc]);
	function end(reason = "") {
		current.current?.hangup();
		current.current = undefined;
		setStatus("idle");
		setError(reason);
		setMuted(false);
		setPending(0);
		setCaptions([]);
	}
	if (!rpc || !configured)
		return (
			<ErrorLine
				text={held.kind === "failed" ? held.error : held.kind === "unavailable" ? held.why : action.error}
			/>
		);
	const save = async (key: string, workspace: string) => {
		setError("");
		setSaving(true);
		const result = await action.overlap((ctx) => rpc.save({ vendor, key, workspace }, ctx));
		setSaving(false);
		if (result.kind === "done") configure(result.value);
		else if (result.kind === "failed") setError(result.error);
	};
	function caption(speaker: "user" | "assistant", delta: string) {
		setCaptions((lines) => {
			const last = lines.at(-1);
			return last?.speaker === speaker
				? [...lines.slice(0, -1), { speaker, text: last.text + delta }]
				: [...lines, { speaker, text: delta }];
		});
	}
	const start = () => {
		if (current.current) return;
		setError("");
		setStatus("connecting");
		current.current = begin(providers[vendor], {
			ready: () => setStatus("active"),
			fail: end,
			describe: (stage) => t(stage),
			pending: setPending,
			caption,
			async authorize(offer) {
				const result = await action.overlap((ctx) => rpc.authorize({ vendor, offer }, ctx));
				if (result.kind !== "done")
					throw Error(result.kind === "failed" ? result.error : "Voice authorization interrupted.");
				return result.value;
			},
			async relay(requestId, message) {
				const result = await action.overlap((ctx) => rpc.relay({ requestId, message }, ctx));
				if (result.kind !== "done") {
					throw Error("Agent unavailable.");
				}
				return result.value;
			},
		});
	};
	return (
		<Panel
			{...{ vendor, configured, status, error, captions, pending, muted, start, save }}
			busy={saving}
			choose={(next) => {
				end();
				pick(next);
			}}
			hangup={() => end()}
			mute={() => {
				current.current?.mute(!muted);
				setMuted(!muted);
			}}
		/>
	);
}

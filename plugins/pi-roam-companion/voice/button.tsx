import { companionPlugin } from "../plugin.ts";
import { transcript } from "./captions.ts";
import { VoiceBar } from "./bar.tsx";
import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId, FacetSelf } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	SheetFrame,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useSheet,
	pageHold,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { composerPart, type ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { VoiceHub } from "./contract.ts";
import { useRecipients } from "./use-recipients.ts";
import { resolve, spokenAddress, type Address } from "./recipients.ts";
import { voiceMessages } from "./messages.ts";
import { Panel, type PanelProps } from "./panel.tsx";
import { unavailable } from "./prompt.ts";
import type { Vendor, Offer } from "./types.ts";
import { begin } from "./call.ts";
import { connect as gemini } from "./gemini.ts";
import { connect as openai } from "./openai.ts";
import { connect as grok } from "./grok.ts";
import { connect as qwen } from "./qwen.ts";

const providers = { gemini, openai, grok, qwen };
const main = ["main"] as const;
const none = [] as const;

const sheetId = "geminixiang.companion.voice";
export function registerVoice(self: FacetSelf) {
	let show: ((session: SessionId | null) => void) | undefined;
	composerPart(self, {
		slot: "controls",
		part: companionPlugin.id("voice"),
		component: function VoiceButton({ where }: ComposerButtonProps) {
			const me = useMe();
			const { session, conversation } = where;
			if (me?.kind !== "person" || !me.owner) return null;
			if (!session) return <Wave open={() => show?.(null)} />;
			return <MainButton session={session} conversation={conversation} open={() => show?.(session)} />;
		},
	});
	pageHold(self, function VoiceHost() {
		const me = useMe();
		const [session, select] = useState<SessionId | null>();
		const sheet = useSheet();
		const callRef = useRef<ReturnType<typeof begin>>(undefined);
		useEffect(() => {
			show = (target) => {
				if (!callRef.current) select(target);
				sheet.open(sheetId, {
					ended: () => {
						if (!callRef.current) select(undefined);
					},
				});
			};
			return () => {
				show = undefined;
			};
		}, [sheet]);
		return me?.kind === "person" && me.owner && session !== undefined ? (
			<VoiceSession
				key={session ?? "global"}
				session={session}
				callRef={callRef}
				visible={sheet.isOpen(sheetId)}
				close={() => sheet.close()}
				open={() => show?.(session)}
				dismiss={() => select(undefined)}
			/>
		) : null;
	});
}
function MainButton({
	session,
	conversation,
	open,
}: {
	session: SessionId;
	conversation: ComposerButtonProps["where"]["conversation"];
	open: () => void;
}) {
	const agent = useSessionAgent(session, main);
	if (!conversation || agent.kind !== "ready" || agent.held.data.main !== conversation) return null;
	return <Wave open={open} />;
}
function Wave({ open }: { open: () => void }) {
	const { t } = useMessages(voiceMessages);
	return (
		<IconButton hierarchy="tertiary" data-voice-open="" title={t("title")} aria-label={t("title")} onClick={open}>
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
	);
}
function VoiceSession({
	session,
	callRef,
	visible,
	close,
	open,
	dismiss,
}: {
	session: SessionId | null;
	callRef: React.RefObject<ReturnType<typeof begin> | undefined>;
	visible: boolean;
	close: () => void;
	open: () => void;
	dismiss: () => void;
}) {
	const { t } = useMessages(voiceMessages);
	const directory = useRecipients();
	const directoryRef = useRef(directory);
	useLayoutEffect(() => {
		directoryRef.current = directory;
	}, [directory]);
	const first = session ? directory?.identities.get(session) : undefined;
	const name = first?.nickname || first?.name || t("global");
	const held = useHeld(VoiceHub, {}, none);
	const rpc = held.kind === "ready" ? held.held.plain : undefined;
	const action = useAction(rpc);
	const [vendor, pick] = useState<Vendor>("gemini");
	const [configured, configure] = useState<Vendor[]>();
	const [status, setStatus] = useState<PanelProps["status"]>("idle");
	const [error, setError] = useState("");
	const [captions, setCaptions] = useState(transcript);
	const [offer, setOffer] = useState<Offer>();
	const [delivery, setDelivery] = useState("");
	const [pending, setPending] = useState(0);
	const [muted, setMuted] = useState(false);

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
		const hide = () => onHide();
		window.addEventListener("pagehide", hide);
		return () => {
			active = false;
			window.removeEventListener("pagehide", hide);
			callRef.current?.hangup();
			callRef.current = undefined;
		};
	}, [rpc, callRef]);
	function end(reason = "") {
		callRef.current?.hangup();
		callRef.current = undefined;
		setStatus("idle");
		setError(reason);
		setMuted(false);
		setPending(0);
		setOffer(undefined);
		setDelivery("");
		setCaptions(transcript);
	}
	const mute = () => {
		callRef.current?.mute(!muted);
		setMuted(!muted);
	};
	if (!visible)
		return status !== "idle" || error ? (
			<VoiceBar
				name={name}
				status={status}
				muted={muted}
				mute={mute}
				open={open}
				hangup={() => {
					end();
					dismiss();
				}}
			/>
		) : null;
	const title = first ? `${t("title")} · ${t("defaultAgent", name)}` : t("global");
	if (!rpc || !configured)
		return (
			<SheetFrame title={title} onClose={close}>
				<ErrorLine
					text={held.kind === "failed" ? held.error : held.kind === "unavailable" ? held.why : action.error}
				/>
			</SheetFrame>
		);
	const save = async (key: string, workspace: string) => {
		setError("");
		setSaving(true);
		const result = await action.overlap((ctx) => rpc.save({ vendor, key, workspace }, ctx));
		setSaving(false);
		if (result.kind === "done") configure(result.value);
		else if (result.kind === "failed") setError(result.error);
	};
	const start = () => {
		if (callRef.current) return;
		setError("");
		setStatus("connecting");
		let last: Address | undefined;
		callRef.current = begin(providers[vendor], {
			ready: () => setStatus("active"),
			fail: end,
			describe: (stage) => t(stage),
			pending: setPending,
			offer: setOffer,
			caption(speaker, text) {
				if (speaker === "user") setDelivery("");
				captions.append(speaker, text);
			},
			async authorize(sdp) {
				const result = await action.overlap((ctx) => rpc.authorize({ vendor, offer: sdp }, ctx));
				if (result.kind !== "done")
					throw Error(result.kind === "failed" ? result.error : "Voice authorization interrupted.");
				return result.value;
			},
			async relay(requestId, message, target) {
				const source = callRef.current;
				const address = resolve(directoryRef.current, session ?? undefined, last, target ?? spokenAddress(message));
				if (typeof address === "string") {
					last = undefined;
					const notice = t(address);
					setDelivery(notice);
					return notice;
				}
				last = address;
				setDelivery("");
				captions.note(t("sending", address.label));
				const result = await action.overlap((ctx) =>
					rpc.relay({ session: address.session, requestId, message }, ctx),
				);
				if (source !== callRef.current) throw Error("Call ended.");
				if (result.kind !== "done" || result.value === unavailable) {
					if (last === address) last = undefined;
					setDelivery(t("relayFailed"));
					captions.note(t("noReply", address.label));
					throw Error("Agent unavailable.");
				}
				const receipt = t("relayAnswered", address.label);
				setDelivery(receipt);
				captions.note(receipt);
				return JSON.stringify({ from: address.spoken, reply: result.value });
			},
		});
	};
	return (
		<SheetFrame title={title} onClose={close}>
			<Panel
				{...{ vendor, configured, status, error, captions, pending, offer, delivery, muted, start, save }}
				busy={saving}
				choose={(next) => {
					end();
					pick(next);
				}}
				hangup={() => end()}
				mute={mute}
				minimize={close}
			/>
		</SheetFrame>
	);
}

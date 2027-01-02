import { Button, Dropdown, Field, Input } from "@earendil-works/elanor-react";
import { ErrorLine, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { transcript } from "./captions.ts";
import { signup } from "./links.ts";
import { voiceMessages } from "./messages.ts";
import styles from "./panel.module.css";
import { models, type Vendor, type Offer } from "./types.ts";

export type PanelProps = {
	vendor: Vendor;
	configured: readonly Vendor[];
	status: "idle" | "connecting" | "active";
	muted: boolean;
	pending: number;
	offer: Offer | undefined;
	delivery: string;
	error: string;
	busy: boolean;
	captions: ReturnType<typeof transcript>;
	choose: (v: Vendor) => void;
	save: (key: string, workspace: string) => void;
	start: () => void;
	hangup: () => void;
	minimize: () => void;
	mute: () => void;
};

const vendors: Record<Vendor, string> = {
	gemini: "Google Gemini",
	openai: "OpenAI",
	grok: "xAI Grok",
	qwen: "Alibaba Cloud Qwen",
};
const items = (["gemini", "openai", "grok", "qwen"] as const).map((value) => ({ value, label: vendors[value] }));

export function Panel(props: PanelProps) {
	const { t } = useMessages(voiceMessages);
	const { vendor, status, busy, configured, error, choose } = props;
	const saved = configured.includes(vendor);
	const popup = usePopup();
	return (
		<div className={styles.panel} data-voice-panel={status}>
			<div className={styles.service}>
				<Dropdown.Root<Vendor>
					items={items}
					disabled={busy && status === "idle"}
					value={vendor}
					onOpenChange={popup.onOpenChange}
					open={popup.open}
					onValueChange={(next) => {
						if (next !== null && next !== vendor) choose(next);
					}}
				>
					<Dropdown.Trigger aria-label={t("vendor")} data-voice-vendor={vendor}>
						<Dropdown.Value />
						<Dropdown.Icon />
					</Dropdown.Trigger>
					<Dropdown.Portal>
						<Dropdown.Positioner>
							<Dropdown.Popup>
								<Dropdown.List>
									{items.map(({ value, label }) => (
										<Dropdown.Item key={value} data-voice-option={value} value={value}>
											<Dropdown.ItemText>{label}</Dropdown.ItemText>
											<Dropdown.ItemIndicator />
										</Dropdown.Item>
									))}
								</Dropdown.List>
							</Dropdown.Popup>
						</Dropdown.Positioner>
					</Dropdown.Portal>
				</Dropdown.Root>
				<span className={styles.note}>{models[vendor]}</span>
			</div>
			{status === "idle" ? (
				<>
					<p className={styles.note}>
						{t("disclosure", vendors[vendor])} {t("authority")}
					</p>
					<Setup
						key={`${vendor}:${saved}`}
						vendor={vendor}
						saved={saved}
						busy={busy}
						save={props.save}
						start={props.start}
					/>
				</>
			) : (
				<>
					<Button data-voice-minimize="" hierarchy="secondary" onClick={props.minimize}>
						{t("minimize")}
					</Button>
					<p className={styles.note}>{t("change")}</p>
					<CallControls {...props} />
					{status === "active" && !props.pending ? (
						<p className={styles.note} data-voice-delivery="">
							{props.delivery || t("relayHint")}
						</p>
					) : null}
					{status === "active" && props.offer ? (
						<div data-voice-offer="">
							<p className={styles.note}>{props.offer.text}</p>
							<Button hierarchy="secondary" data-voice-send="" onClick={() => void props.offer?.send()}>
								{t("relaySend")}
							</Button>
						</div>
					) : null}
					{status === "active" ? <Captions key={vendor} captions={props.captions} /> : null}
				</>
			)}
			{error ? <ErrorLine text={error} /> : null}
		</div>
	);
}

function Setup({
	vendor,
	saved,
	busy,
	save,
	start,
}: Pick<PanelProps, "vendor" | "busy" | "save" | "start"> & { saved: boolean }) {
	const { t } = useMessages(voiceMessages);
	const [key, setKey] = useState("");
	const [workspace, setWorkspace] = useState("");
	const [editing, edit] = useState(!saved);
	const [deleting, confirm] = useState(false);
	const qwen = vendor === "qwen";
	function close() {
		setKey("");
		setWorkspace("");
		confirm(false);
		edit(false);
	}
	if (!editing)
		return (
			<>
				<div className={styles.row}>
					<span className={styles.note}>{t("saved")}</span>
					<Button hierarchy="tertiary" data-voice-edit="" disabled={busy} onClick={() => edit(true)}>
						{t("edit")}
					</Button>
				</div>
				<Button data-voice-start="" disabled={busy} onClick={start}>
					{t("start")}
				</Button>
			</>
		);
	if (deleting)
		return (
			<>
				<p>{t("confirm", vendors[vendor])}</p>
				<div className={styles.controls}>
					<Button hierarchy="secondary" disabled={busy} onClick={() => confirm(false)}>
						{t("cancel")}
					</Button>
					<Button
						semantic="negative"
						data-voice-confirm=""
						disabled={busy}
						onClick={() => {
							close();
							save("", "");
						}}
					>
						{t("remove")}
					</Button>
				</div>
			</>
		);
	return (
		<>
			<Field.Root>
				<div className={styles.row}>
					<Field.Label>{t("key")}</Field.Label>
					<a className={styles.link} href={signup[vendor]} target="_blank" rel="noopener noreferrer">
						{t("getKey")}
					</a>
				</div>
				<Input
					type="password"
					autoComplete="new-password"
					spellCheck={false}
					data-voice-key=""
					disabled={busy}
					value={key}
					onValueChange={setKey}
				/>
			</Field.Root>
			{qwen ? (
				<Field.Root>
					<Field.Label>{t("workspace")}</Field.Label>
					<Input
						autoComplete="off"
						autoCapitalize="none"
						spellCheck={false}
						data-voice-workspace=""
						disabled={busy}
						value={workspace}
						onValueChange={setWorkspace}
					/>
				</Field.Root>
			) : null}
			<div className={styles.controls}>
				{saved ? (
					<Button hierarchy="secondary" disabled={busy} onClick={close}>
						{t("cancel")}
					</Button>
				) : null}
				<Button
					data-voice-save=""
					pending={busy}
					disabled={busy || !key.trim() || (qwen && !workspace.trim())}
					onClick={() => {
						save(key.trim(), workspace.trim());
						setKey("");
						if (saved) close();
					}}
				>
					{t("save")}
				</Button>
			</div>
			{saved ? (
				<Button
					hierarchy="tertiary"
					semantic="negative"
					data-voice-delete=""
					disabled={busy}
					onClick={() => confirm(true)}
				>
					{t("remove")}
				</Button>
			) : null}
		</>
	);
}

function CallControls({ status, muted, mute, hangup, pending }: PanelProps) {
	const { t } = useMessages(voiceMessages);
	const active = status === "active";
	return (
		<>
			<output className={styles.status} data-live={active && !muted ? "" : undefined}>
				{t(active ? (muted ? "muted" : "active") : "connecting")}
			</output>
			<div className={styles.controls}>
				{active ? (
					<Button data-voice-mute="" hierarchy="secondary" onClick={mute}>
						{t(muted ? "unmute" : "mute")}
					</Button>
				) : null}
				<Button data-voice-hangup="" semantic="negative" onClick={hangup}>
					{t("hangup")}
				</Button>
			</div>
			{pending > 0 ? (
				<output className={styles.note} data-voice-pending={pending}>
					{t("pending", pending)}
				</output>
			) : null}
		</>
	);
}

function Captions({ captions: source }: Pick<PanelProps, "captions">) {
	const captions = useSyncExternalStore(source.subscribe, source.snapshot);
	const { t } = useMessages(voiceMessages);
	const box = useRef<HTMLElement>(null);
	const follow = useRef(true);
	const count = captions.length;
	const last = captions.at(-1)?.text;
	useLayoutEffect(() => {
		const node = box.current;
		if (!count) follow.current = true;
		if (node && last !== undefined && follow.current) node.scrollTop = node.scrollHeight;
	}, [count, last]);
	if (!count) return null;
	return (
		<section
			ref={box}
			className={styles.captions}
			data-voice-captions=""
			aria-label={t("captions")}
			onScroll={(event) => {
				const node = event.currentTarget;
				follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 16;
			}}
		>
			{captions.map(({ speaker, text }, i) => (
				<p key={i}>
					<span className={styles.speaker}>{t(speaker)}</span>
					{text}
				</p>
			))}
		</section>
	);
}

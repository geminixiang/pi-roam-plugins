import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { VoiceButton } from "./voice/button.tsx";
import { voiceMessages } from "./voice/messages.ts";
import { Button } from "@earendil-works/elanor-react";
import { defineFacet, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	createPortal,
	pageHold,
	SheetFrame,
	useMessages,
	useNarrowViewport,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { SettingsDetailSheet } from "@earendil-works/pi-roam/v1/web/things";
import { CodingRailActions } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf, reasonOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useState } from "react";
import { Avatar } from "./avatar.tsx";
import { useChoices, type Picked } from "./choices.ts";
import { avatars } from "./contract.ts";
import { companionPlugin } from "./plugin.ts";
import { useLiveMotion } from "./live.ts";
import type { Motion } from "./motion.ts";
import { messages } from "./messages.ts";
import { Portrait, useMotion } from "./portrait.tsx";
import { useCompanionAnchors } from "./rail.ts";
import styles from "./companion.module.css";
type Target = { id: WorkspaceId; name: string };
const sheetName = "geminixiang.companion.avatar";
export default defineFacet((_host, self) => {
	let show: ((target: Target) => void) | undefined;
	self.contribute(Translations, [...messages.translations, ...voiceMessages.translations]);
	composerPart(self, { slot: "controls", part: companionPlugin.id("voice"), component: VoiceButton });
	self.contribute(CodingRailActions, [
		{
			id: companionPlugin.id("choose"),
			title: messages.message("title"),
			order: 72,
			appliesTo: (row) =>
				row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name && row.presence.kind === "present",
			run: async (row) => {
				if (row.kind === "workspace") requestAnimationFrame(() => show?.({ id: row.workspace, name: row.name }));
			},
		},
	]);
	pageHold(self, function Companion() {
		const { picks, ready, save } = useChoices();
		const sheet = useSheet();
		const motion = useMotion();
		const [target, setTarget] = useState<Target>();
		const { links, chats, compact } = useCompanionAnchors(picks.size > 0);
		function open(value: Target) {
			setTarget(value);
			sheet.open(sheetName);
		}
		useEffect(() => {
			show = open;
			return () => {
				show = undefined;
			};
		});
		return (
			<>
				{chats.map(({ root, id, anchor }) => {
					const choice = picks.get(id);
					return choice
						? createPortal(
								<ChatButton key={id} choice={choice} animate={motion.enabled} open={open} root={root} />,
								anchor,
							)
						: null;
				})}
				{compact.map(({ anchor, pins }, index) =>
					createPortal(
						<CompactPins pins={pins} picks={picks} animate={motion.enabled} />,
						anchor,
						"compact:" + index,
					),
				)}
				{links.map((link, index) => {
					const id = link.dataset.codingRow;
					const choice = id ? picks.get(id) : undefined;
					const line = link.parentElement;
					return choice && line
						? createPortal(
								<CompanionButton choice={choice} animate={motion.enabled} open={open} place="rail" />,
								line,
								choice.id + ":" + index,
							)
						: null;
				})}
				{target && sheet.isOpen(sheetName) && (
					<Profile
						key={target.id}
						root={chats.find((c) => c.id === target.id)?.root}
						motion={motion}
						name={target.name}
						choice={picks.get(target.id)}
						ready={ready}
						close={() => sheet.close()}
						save={(kind) => save(target.id, kind)}
					/>
				)}
			</>
		);
	});
});
function CompactPins({
	pins,
	picks,
	animate,
}: {
	pins: HTMLAnchorElement[];
	picks: ReadonlyMap<string, Picked>;
	animate: boolean;
}) {
	const { t } = useMessages(messages);
	const icons = pins.flatMap((link) => {
		const id = link.dataset.codingRow;
		const choice = id ? picks.get(id) : undefined;
		if (!choice || !link.href) return [];
		const { row, avatar } = choice;
		const signal = markOf(row);
		const status = signal === "idle" ? "sleep" : signal;
		return [
			<a
				key={choice.id}
				className={styles.pin}
				data-companion-pin={choice.id}
				href={link.href}
				aria-current={link.getAttribute("aria-current") === "page" ? "page" : undefined}
				aria-label={row.name + " · " + t(status)}
				title={row.name}
				onClick={(e) => {
					if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && link.isConnected) {
						e.preventDefault();
						link.click();
					}
				}}
			>
				{animate && status !== "sleep" ? (
					<Portrait kind={avatar} motion={status} rail />
				) : (
					<Avatar kind={avatar} motion={status} />
				)}
			</a>,
		];
	});
	return icons.length ? <div className={styles.pins}>{icons}</div> : null;
}
function Profile({
	root,
	motion,
	name,
	choice,
	ready,
	close,
	save,
}: {
	root?: HTMLElement;
	motion: ReturnType<typeof useMotion>;
	name: string;
	choice: Picked | undefined;
	ready: boolean;
	close: () => void;
	save: (kind: string | null) => Promise<void>;
}) {
	const { t } = useMessages(messages);
	const Frame = useNarrowViewport() ? SettingsDetailSheet : SheetFrame;
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const active = choice?.avatar;
	const row = choice?.row;
	const status = row ? markOf(row) : undefined;
	async function commit(value: string | null) {
		if (busy || !ready) return;
		if (value === active) {
			close();
			return;
		}
		setBusy(true);
		setError("");
		try {
			await save(value);
			close();
		} catch (e) {
			setError(String(e));
			setBusy(false);
		}
	}
	return (
		<Frame title={t("title")} onClose={close}>
			<div className={styles.panel} data-companion-sheet="">
				<div className={styles.identity}>
					{choice &&
						(root ? (
							<LiveFace root={root} choice={choice} enabled={motion.enabled} label={t("greet")} />
						) : (
							<Face
								kind={choice.avatar}
								enabled={motion.enabled}
								label={t("greet")}
								status={!status || status === "idle" ? "sleep" : status}
							/>
						))}
					<strong>{row?.name ?? name}</strong>
				</div>
				{row && status === "failed" && <div className={styles.details}>{reasonOf(row)}</div>}
				<div className={styles.options}>
					{avatars.map((kind) => (
						<button
							type="button"
							key={kind}
							aria-label={t(kind)}
							title={t(kind)}
							aria-pressed={active === kind}
							disabled={busy || !ready}
							onClick={() => commit(kind)}
						>
							<Avatar kind={kind} size={38} />
						</button>
					))}
				</div>
				{!ready && <div className={styles.details}>{t("unable")}</div>}
				{error && <div role="alert">{error}</div>}
				<div className={styles.actions}>
					<label className={styles.motion}>
						<input
							type="checkbox"
							checked={motion.enabled}
							disabled={motion.reduced}
							onChange={(e) => motion.change(e.currentTarget.checked)}
						/>
						{t(motion.reduced ? "reduced" : "motion")}
					</label>
					{choice && (
						<Button hierarchy="tertiary" disabled={busy || !ready} onClick={() => commit(null)}>
							{t("remove")}
						</Button>
					)}
				</div>
			</div>
		</Frame>
	);
}

type ButtonProps = { choice: Picked; animate: boolean; open: (target: Target) => void };
function ChatButton({ root, ...props }: ButtonProps & { root: HTMLElement }) {
	const live = useLiveMotion(root, props.choice);
	return <CompanionButton {...props} place="chat" status={live} />;
}
function CompanionButton({
	choice,
	animate,
	open,
	place,
	status: signal = markOf(choice.row),
}: ButtonProps & { place: "chat" | "rail"; status?: Motion }) {
	const { t } = useMessages(messages);
	const { row, avatar, id } = choice;
	const rail = place === "rail";
	const status = signal === "idle" ? "sleep" : signal;
	return (
		<button
			type="button"
			className={rail ? styles.portrait : styles.top}
			data-companion-top={rail ? undefined : avatar}
			data-companion-avatar={rail ? avatar : undefined}
			data-status={status}
			aria-label={`${t("open", row.name)} · ${t(status)}`}
			onClick={() => open({ id, name: row.name })}
		>
			{animate && (!rail || status !== "sleep") ? (
				<Portrait kind={avatar} motion={status} rail={rail} />
			) : (
				<Avatar kind={avatar} size={rail ? 32 : 44} motion={status} />
			)}
		</button>
	);
}

function LiveFace({
	root,
	choice,
	enabled,
	label,
}: {
	root: HTMLElement;
	choice: Picked;
	enabled: boolean;
	label: string;
}) {
	const status = useLiveMotion(root, choice);
	return <Face kind={choice.avatar} enabled={enabled} label={label} status={status} />;
}
function Face({ kind, enabled, label, status }: { kind: string; enabled: boolean; label: string; status: Motion }) {
	return enabled ? (
		<Portrait kind={kind} motion={status} label={label} />
	) : (
		<Avatar kind={kind} size={48} motion={status} />
	);
}

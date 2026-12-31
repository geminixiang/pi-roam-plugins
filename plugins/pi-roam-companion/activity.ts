import type { RunState } from "@earendil-works/pi-roam/v1/sessions";
import type { SessionStatus } from "@earendil-works/pi-roam/v1/web/sessions";
import type { Motion } from "./motion.ts";

export type Cues = {
	typing: boolean;
	listening: boolean;
	transcribing: boolean;
	waiting: boolean;
	replying: boolean;
	background: boolean;
};

export function activity(run: RunState | undefined, status: SessionStatus, cues: Cues): Motion {
	if (cues.waiting) return "waiting";
	if (cues.listening) return "listening";
	if (cues.transcribing) return "transcribing";
	if (run?.kind === "busy") {
		const step = run.work?.step;
		switch (step?.kind) {
			case "compacting":
				return "compacting";
			case "thinking":
				return cues.replying ? "replying" : "thinking";
			case "tools": {
				if (step.names.some((name) => /(?:^|__)(?:ask|ask_elevation|request)$/.test(name))) return "waiting";
				if (step.names.some((name) => /(?:^|__)(?:search|web_search|grep|find)$/.test(name))) return "searching";
				if (step.names.some((name) => /(?:^|__)(?:bash|shell|run_command)$/.test(name))) return "bash";
				if (step.names.some((name) => /(?:^|__)(?:read|read_file)$/.test(name))) return "reading";
				if (step.names.some((name) => /(?:^|__)(?:write|edit|apply_patch|write_file)$/.test(name)))
					return "writing";
				return "tools";
			}
			case "working":
			case undefined:
				return cues.replying ? "replying" : "working";
		}
	}
	if (cues.typing) return "typing";
	if (run?.kind === "failed" || status === "failed") return "failed";
	if (status === "unread") return "unread";
	if (cues.background || (status === "working" && run !== undefined)) return "background";
	if (status === "working") return "working";

	if (run?.kind === "stopped") return "stopped";
	return "sleep";
}

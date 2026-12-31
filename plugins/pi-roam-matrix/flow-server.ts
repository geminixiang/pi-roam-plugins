import { localOwner } from "./bridges.ts";
import { AgentRules } from "./agent-rules.ts";
import { sleep, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { Flow, initial, type Health } from "./flow.ts";
import { Store } from "./subscription-server.ts";
import { login } from "./grants-server.ts";
import { localReader } from "./local.ts";
import { origin } from "./account-server.ts";
import { provision } from "./slack-server.ts";
import { Trust } from "./trust-store.ts";
import type { Answer } from "./slack-flow.ts";
export function slackStatus(logins: Answer["logins"]): Health["slack"] {
	if (!logins?.length) return "offline";
	if (logins.every((l) => l.state?.state_event === "CONNECTED")) return "online";
	if (logins.every((l) => ["BAD_CREDENTIALS", "LOGGED_OUT", "DISCONNECTED"].includes(l.state?.state_event ?? "")))
		return "offline";
	return "unknown";
}
export function serveFlow(host: FacetHost<PiRoamPrincipal>) {
	host.serve(
		AgentRules,
		({ session }, _principal, _grant, self) => {
			const store = self.get(Store, {});
			return { rules: self.derive([store.ruleInfo], ([rules]) => rules.filter((r) => r.session === session)) };
		},
		{ admit: admitOwner, untraced: true },
	);
	host.serve(
		Flow,
		(_params, principal, _grant, self) => {
			if (principal.kind !== "person") throw Error("Owner required");
			const account = login(self),
				store = self.get(Store, {}),
				trust = self.get(Trust, {});
			const health = self.writable<Health>(initial);
			self.onLive(async (ctx) => {
				for (;;) {
					const next: Health = { ...initial, matrix: "unknown", slack: "unknown" };
					try {
						const { ca, user, token } = await account(principal.person, ctx);
						const read = localReader(origin, ca);
						const me = await read(new URL("/_matrix/client/v3/account/whoami", origin), {
							method: "GET",
							redirect: "error",
							headers: { Authorization: "Bearer " + token },
							signal: AbortSignal.timeout(6000),
						});
						next.matrix = (await me.json()).user_id === user ? "online" : "offline";
						if (user === localOwner && next.matrix === "online") {
							const [state, scope] = await Promise.allSettled([provision("whoami"), trust.snapshot({}, ctx)]);
							if (state.status === "fulfilled") {
								next.slack = slackStatus(state.value.logins);
								next.workspace =
									state.value.logins?.map((l) => l.name?.split(" - ")[0] ?? "Slack").join("、") ?? "";
							}
							if (scope.status === "fulfilled" && scope.value) {
								next.rooms = scope.value.rooms.length;
								next.trusted = true;
								next.workspace = scope.value.name;
							}
						}
					} catch {
						ctx.abortSignal?.throwIfAborted();
						next.matrix = "offline";
					}
					next.checked = Date.now();
					health.set(next);
					await sleep(20000, ctx);
				}
			});
			return { health: self.derive([health], ([v]) => v), traffic: self.derive([store.traffic], ([v]) => v) };
		},
		{ admit: admitOwner, untraced: true },
	);
}

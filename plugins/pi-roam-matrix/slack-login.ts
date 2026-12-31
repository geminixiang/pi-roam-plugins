import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { localOwner } from "./bridges.ts";
import { login } from "./grants-server.ts";
import { localReader } from "./local.ts";
import { origin } from "./account-server.ts";
import { Slack } from "./slack.ts";
import { provision } from "./slack-server.ts";
import { result as slackResult, slackFlow } from "./slack-flow.ts";
export function serveSlackLogin(host: FacetHost<PiRoamPrincipal>) {
	const flows = new Map<string, ReturnType<typeof slackFlow>>();
	host.serve(
		Slack,
		(_params, principal, _grant, self) => {
			if (principal.kind !== "person") throw Error("Owner required");
			const person = principal.person;
			const current = login(self);
			return {
				change: async (q, ctx) => {
					const valid = await current(person, ctx)
						.then(async (auth) => {
							if (auth.user !== localOwner) return false;
							const me = await localReader(origin, auth.ca)(
								new URL("/_matrix/client/v3/account/whoami", origin),
								{
									method: "GET",
									redirect: "error",
									headers: { Authorization: "Bearer " + auth.token },
									signal: AbortSignal.timeout(12000),
								},
							);
							return (await me.json()).user_id === auth.user;
						})
						.catch(() => false);
					if (!valid) return slackResult("請重新確認本機 Matrix owner 的登入狀態。", "error");
					let flow = flows.get(person);
					if (!flow) {
						flow = slackFlow(provision);
						flows.set(person, flow);
					}
					return flow.change(q);
				},
			};
		},
		{ admit: admitOwner, untraced: true },
	);
	return async (person: string) => {
		const pending = flows.get(person);
		flows.delete(person);
		await pending?.cancel();
	};
}

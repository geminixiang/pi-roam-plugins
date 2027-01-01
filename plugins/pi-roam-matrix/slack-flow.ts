import type { SlackReply, SlackRequest } from "./slack.ts";
export type Answer = {
	type?: string;
	step_id?: string;
	login_id?: string;
	user_input?: { fields?: { id: string; options?: (string | { value?: string; id?: string; label?: string })[] }[] };
	logins?: { id?: string; name?: string; profile?: { name?: string }; state?: { state_event?: string } }[];
};
export type Call = (route: string, form?: Record<string, string>) => Promise<Answer>;
const fields: Record<string, string> = {
	enter_email: "email",
	enter_email_code: "code",
	two_factor: "two_factor_code",
	select_workspace: "workspace",
};
export function result(status = "", step = ""): SlackReply {
	return { step, status, options: [], accounts: [] };
}
export function slackFlow(call: Call) {
	let id = "",
		current = result(),
		busy = false,
		expires = 0;
	function reset() {
		id = "";
		current = result();
		expires = 0;
	}
	async function cancel() {
		const old = id;
		reset();
		if (old) await call("login/cancel/" + encodeURIComponent(old), {}).catch(() => undefined);
	}
	async function status() {
		const data = await call("whoami");
		if (!Array.isArray(data.logins) && data.logins != null) throw Error("Malformed login list");
		return {
			...result(),
			accounts: (data.logins ?? []).map((a) => ({
				name: a.name || a.profile?.name || "Slack Workspace",
				state: a.state?.state_event || "UNKNOWN",
			})),
		};
	}
	async function next(answer: Answer, prev: string): Promise<SlackReply> {
		if (answer.type === "complete") {
			reset();
			return { ...(await status()), status: "授權流程完成，請確認下方連線狀態。" };
		}
		if (answer.login_id) id = answer.login_id;
		if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
			reset();
			throw Error("Invalid flow");
		}
		const step = answer.step_id?.replace(/^fi\.mau\.slack\.login\./, "") ?? "";
		if (answer.type === "cookies" || answer.type === "webauthn") {
			await cancel();
			return result(
				step === "email_captcha"
					? "Slack 要求人機驗證，這次登入已停止。請在支援此驗證的 mautrix-manager 完成 Email 登入，再回來按「更新 Slack 狀態」。一般 Slack 網頁登入不會連接 Bridge。"
					: "此工作區要求瀏覽器或 SSO 驗證，目前 Roam 無法接續。未連接 Slack。",
				"blocked",
			);
		}
		const field = answer.user_input?.fields?.[0];
		if (answer.type !== "user_input" || !field || !Object.hasOwn(fields, step) || field.id !== fields[step]) {
			await cancel();
			return result("Bridge 要求未支援的登入步驟，流程已停止。", "blocked");
		}
		const options = (field.options ?? [])
			.map((x) => (typeof x === "string" ? x : (x.value ?? x.id ?? x.label ?? "")))
			.filter(Boolean);
		if (step === "select_workspace" && !options.length) {
			await cancel();
			return result("沒有可選的工作區。", "blocked");
		}
		current = {
			...result(
				prev === step
					? "資料未被接受，請檢查後再試。"
					: prev && step === "enter_email"
						? "請重新確認信箱，或稍後再試。"
						: "",
				step,
			),
			options,
		};
		expires = Date.now() + 600000;
		return current;
	}
	return {
		cancel,
		async change(q: SlackRequest): Promise<SlackReply> {
			if (busy) return result("登入處理中，請重新整理");
			busy = true;
			try {
				if (expires && Date.now() > expires) await cancel();
				if (q.action === "cancel") {
					await cancel();
					return result("已停止本次登入");
				}
				if (q.action === "status") return id ? current : await status();
				if (q.action === "start") {
					if (id) return current;
					return await next(await call("login/start/email", {}), "");
				}
				if (!id || q.step !== current.step) return result("登入步驟已變更，請重新整理");
				const value = q.value.trim();
				const step = current.step;
				if (step !== "enter_email" && !q.consent) return { ...current, status: "請先確認工作區同步權限。" };
				const ok =
					step === "enter_email"
						? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
						: step === "enter_email_code"
							? /^[a-z0-9]{3}-?[a-z0-9]{3}$/i.test(value)
							: step === "two_factor"
								? /^\d{6}$/.test(value)
								: current.options.includes(value);
				if (!ok) return { ...current, status: "請確認輸入格式。" };
				return await next(
					await call(`login/step/${encodeURIComponent(id)}/fi.mau.slack.login.${step}/user_input`, {
						[fields[step]]: value,
					}),
					step,
				);
			} catch {
				await cancel();
				return result("無法確認 Slack Bridge 狀態。請重新整理，勿重複送出驗證碼。", "error");
			} finally {
				busy = false;
			}
		},
	};
}

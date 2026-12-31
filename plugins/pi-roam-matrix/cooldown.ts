export function delayMs(body: string, header?: string) {
	let value: unknown;
	try {
		value = JSON.parse(body)?.retry_after_ms;
	} catch {
		value = undefined;
	}
	const ms = typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
	const seconds = Number(header);
	return Math.ceil(Math.max(ms, Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0));
}
export function waitStatus(until: number) {
	return `Matrix 暫時限制登入次數，請稍後再試｜${until}`;
}
export function deadline(status: string) {
	const match = /^Matrix 暫時限制登入次數，請稍後再試｜(\d+)$/.exec(status);
	return match ? Number(match[1]) : 0;
}

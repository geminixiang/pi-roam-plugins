export function startOf(text: string, max: number): string {
	if (text.length <= max) return text;
	const notice = (kept: number) =>
		`[Too long to show whole: the last ${text.length - kept} characters are missing.]\n`;
	const kept = max - notice(0).length;
	return notice(kept) + text.slice(0, kept);
}

export function endOf(text: string, max: number): string {
	if (text.length <= max) return text;
	const notice = (kept: number) =>
		`[Too long to send whole: the first ${text.length - kept} characters are missing.]\n`;
	const kept = max - notice(0).length;
	return notice(kept) + text.slice(-kept);
}

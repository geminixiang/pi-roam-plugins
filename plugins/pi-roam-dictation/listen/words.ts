const CHINESE = /[\u3400-\u9fff]/;
const NARROW_COMMA = /(?<=[\u3400-\u9fff]),\s*(?=[\u3400-\u9fff])/g;
const PUNCTUATION = /[，。、？！：；,.?!:;]$/;

export function between(before: string, after: string): string {
	if (before === "" || after === "") return "";
	const chinese = CHINESE.test(before.slice(-1)) && CHINESE.test(after.charAt(0));
	return chinese && !PUNCTUATION.test(before) ? "，" : " ";
}

export const written = (recognized: string): string =>
	recognized
		.trim()
		.split(/\s+/)
		.reduce((text, part) => text + between(text, part) + part, "")
		.replace(NARROW_COMMA, "，");

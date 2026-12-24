import type { Tokens } from "./types.ts";

export const promptOf = ({ input, read, written }: Tokens): number => input + read + written;

export function hitRate(tokens: Tokens): number | undefined {
	const prompt = promptOf(tokens);
	return prompt === 0 ? undefined : tokens.read / prompt;
}

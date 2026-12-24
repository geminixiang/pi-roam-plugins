// What the figures count from an agent's tokens.
import type { Tokens } from "./contract.ts";

/** A prompt's tokens: read from the cache, written to it, and neither. */
export const promptOf = ({ input, read, written }: Tokens): number => input + read + written;

/** The share of a prompt that came from the cache; none before a first prompt. */
export function hitRate(tokens: Tokens): number | undefined {
	const prompt = promptOf(tokens);
	return prompt === 0 ? undefined : tokens.read / prompt;
}

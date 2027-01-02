import type { Api, Model } from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { ACP_API, type AgentSetup, providerTypeOf } from "./contract.ts";

function canonical(value: string): string {
	const id = value.toLowerCase();
	if (id === "none") return "off";
	if (id === "extra_high" || id === "extra-high") return "xhigh";
	return id;
}

export function modelsOf({
	agent,
	models,
	efforts,
	images = true,
}: Pick<AgentSetup, "models" | "efforts"> & { agent: string; images?: boolean }): Model<Api>[] {
	const values = efforts.map(({ value }) => value);
	const pairs = THINKING_LEVELS.map(
		(level) =>
			[
				level,
				values.find((value) => value === level) ?? values.find((value) => canonical(value) === level) ?? null,
			] as const,
	);
	const reasoning = pairs.some(([level, value]) => level !== "off" && value !== null);
	const thinkingLevelMap = Object.fromEntries(pairs);
	return models.map(({ value, name, size }) => ({
		id: value,
		name,
		reasoning,
		thinkingLevelMap,
		api: ACP_API,
		provider: providerTypeOf(agent),
		baseUrl: "http://localhost",
		input: images ? ["text", "image"] : ["text"],
		maxTokens: 64_000,
		contextWindow: size ?? 1_000_000,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	}));
}

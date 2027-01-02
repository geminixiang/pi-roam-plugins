import { z } from "zod";

const arch = process.arch === "arm64" ? "aarch64" : process.arch === "x64" ? "x86_64" : process.arch;

function usesMusl() {
	const report = process.report.getReport();
	return !(
		"header" in report &&
		report.header &&
		typeof report.header === "object" &&
		"glibcVersionRuntime" in report.header
	);
}
const musl = process.platform === "linux" && usesMusl();
export const platform: string = `${process.platform}-${arch}${musl ? "-musl" : ""}`;

const text = z
	.string()
	.min(1)
	.max(256)
	.regex(/^[^\p{Cc}\p{Cf}]+$/u);
const link = z
	.url({ protocol: /^https$/ })
	.max(2048)
	.refine((value) => {
		const url = new URL(value);
		return !url.username && !url.password;
	});
const launch = z.object({ args: z.array(text).max(32).default([]), env: z.record(text, text).default({}) });
const packaged = launch.extend({ package: text });
const binary = launch.extend({ cmd: text, archive: link, sha256: z.string().optional() });
const agent = z.object({
	id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/),
	name: text,
	version: text,
	website: link.optional(),
	repository: link.optional(),
	distribution: z.object({
		binary: z.object({ [platform]: binary.optional() }).optional(),
		npx: packaged.optional(),
		uvx: packaged.optional(),
	}),
});
const index = z.object({ version: z.string().regex(/^1\.\d+\.\d+$/), agents: z.array(agent).min(1).max(2000) });
export type RegistryAgent = z.infer<typeof agent>;
export function parseRegistry(input: unknown): RegistryAgent[] {
	const result = index.safeParse(input);
	if (!result.success) throw new Error("Invalid ACP Registry v1 index.");
	const { agents } = result.data;
	if (new Set(agents.map((a) => a.id)).size !== agents.length) throw new Error("Duplicate ACP Registry IDs.");
	return agents;
}

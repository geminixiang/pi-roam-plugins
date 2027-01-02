import { homedir } from "node:os";
import path from "node:path";
import type { Program } from "../provider/custom.ts";
import type { Entry } from "../provider/directory.ts";
import { binarySupported, installBinary, type Binary } from "./registry-binary.ts";
import { installPackage } from "./registry-packages.ts";
import { registry } from "./registry-data.ts";
import { find } from "./programs.ts";

export type Recipe = {
	id: string;
	label: string;
	url: string;
	version: string;
	command: string;
	args: string[];
	env: Record<string, string>;
	pkg?: { kind: "npx" | "uvx"; package: string };
	binary?: Record<string, Binary>;
};
const arch = process.arch === "arm64" ? "aarch64" : process.arch === "x64" ? "x86_64" : process.arch;
const platform = `${process.platform}-${arch}`;
function directories() {
	const home = homedir();
	return [
		...new Set(
			[
				...(process.env.PATH ?? "").split(":"),
				path.join(home, ".local/bin"),
				path.join(home, ".opencode/bin"),
				path.join(home, ".cargo/bin"),
				path.join(home, ".bun/bin"),
				path.join(home, ".kiro/bin"),
				"/opt/homebrew/bin",
				"/usr/local/bin",
				"/usr/bin",
				"/bin",
			].filter((dir) => path.isAbsolute(dir)),
		),
	].join(":");
}
async function resolve(recipe: Recipe, dirs: string) {
	const { id, label, url, version, command, pkg } = recipe;
	const entry = { id, label, url, version };
	const installed = await find(command, dirs);
	if (installed)
		return {
			entry: { ...entry, state: "installed", source: installed },
			run: async (_root: string) => installed,
		} as const;
	if (pkg) {
		const runner = await find(pkg.kind === "npx" ? "npm" : "uv", dirs);
		if (runner)
			return {
				entry: { ...entry, state: "install", source: `${pkg.kind === "npx" ? "npm" : "PyPI"} · ${pkg.package}` },
				run: (root: string) => installPackage(path.join(root, "packages"), pkg, runner),
			} as const;
	}
	const bin = recipe.binary?.[platform];
	if (bin && binarySupported(bin))
		return {
			entry: { ...entry, state: "install", source: bin.archive },
			run: (root: string) => installBinary(path.join(root, "binaries"), bin),
		} as const;
	return { entry: { ...entry, state: "manual", source: "" } } as const;
}
export async function directory(dirs = directories()): Promise<Entry[]> {
	return Promise.all(registry.map(async (recipe) => (await resolve(recipe, dirs)).entry));
}
export async function prepare(input: Program, dataDir: string, dirs = directories()): Promise<Program> {
	if (!input.command.startsWith("registry:")) return input;
	const recipe = registry.find((r) => `registry:${r.id}` === input.command);
	if (!recipe) throw new Error("Unknown ACP agent.");
	const { entry, run } = await resolve(recipe, dirs);
	if (
		!run ||
		input.label !== entry.label ||
		input.args.length !== 3 ||
		input.args[0] !== entry.version ||
		input.args[1] !== entry.state ||
		input.args[2] !== entry.source
	)
		throw new Error("The ACP installation source changed. Reopen the directory and choose the agent again.");
	const command = await run(path.join(dataDir, "geminixiang.acp"));
	const env = Object.entries(recipe.env).map(([key, value]) => `${key}=${value}`);
	return env.length
		? { label: recipe.label, command: "/usr/bin/env", args: [...env, command, ...recipe.args] }
		: { label: recipe.label, command, args: recipe.args };
}

import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { Program } from "../provider/custom.ts";
import type { Entry, Listing } from "../provider/directory.ts";
import { binarySupported, installBinary, type Binary } from "./registry-binary.ts";
import { installPackage, packagePin, type Distribution } from "./registry-packages.ts";
import { loadRegistry } from "./registry-cache.ts";
import { platform, type RegistryAgent } from "./registry-index.ts";
import { localAgents, type LocalAgent } from "./local-agents.ts";
import { find } from "./programs.ts";

const separateOrLegacy = new Set(["claude-acp", "codex-acp", "antigravity-acp", "opencode-v2"]);
const local = new Map(localAgents.map((agent) => [agent.id, agent]));

function directories() {
	const home = homedir();
	return [
		...new Set(
			[
				...(process.env.PATH ?? "").split(":"),
				...[".local/bin", ".opencode/bin", ".cargo/bin", ".bun/bin", ".kiro/bin"].map((bin) =>
					path.join(home, bin),
				),
				"/opt/homebrew/bin",
				"/usr/local/bin",
				"/usr/bin",
				"/bin",
			].filter((dir) => path.isAbsolute(dir)),
		),
	].join(":");
}

type Launch = { args: string[]; env?: Record<string, string> };
type Plan = Launch & ({ file: string } | { binary: Binary } | { pkg: Distribution; runner: string });
function installPlan(
	agent: RegistryAgent,
	runners: Record<"npx" | "uvx", string | undefined>,
	target: string,
): Plan | undefined {
	const { distribution, version, id } = agent;
	const allowed = (spec: Launch) =>
		Object.entries(spec.env ?? {}).every(([key, value]) => local.get(id)?.env?.[key] === value);
	const binary = distribution.binary?.[target];
	if (binary?.sha256 && allowed(binary)) {
		const { cmd, archive, sha256, args, env } = binary;
		const asset = { cmd, archive, sha256 };
		if (binarySupported(asset)) return { binary: asset, args, env };
	}
	for (const kind of ["npx", "uvx"] as const) {
		const spec = distribution[kind];
		const runner = runners[kind];
		if (!runner || !spec || !allowed(spec)) continue;
		const pkg = { kind, package: spec.package };
		if (packagePin(pkg)?.version === version) return { pkg, runner, args: spec.args, env: spec.env };
	}
}

function describe(plan?: Plan) {
	if (!plan) return { state: "manual", source: "" } as const;
	if ("file" in plan) return { state: "installed", source: plan.file } as const;
	return {
		state: "install",
		source:
			"binary" in plan ? plan.binary.archive : `${plan.pkg.kind === "npx" ? "npm" : "PyPI"} · ${plan.pkg.package}`,
	} as const;
}

function directoryRow(info: Pick<Entry, "id" | "label" | "version" | "url">, plan?: Plan) {
	const item = { ...info, ...describe(plan) };
	const key = createHash("sha256")
		.update(JSON.stringify([item, plan]))
		.digest("hex");
	return { entry: { ...item, key }, plan };
}

function installed(agent: LocalAgent, file: string) {
	return directoryRow(
		{ id: agent.id, label: agent.label, version: "", url: "" },
		{ file, args: agent.args, env: agent.env },
	);
}

const commands = new Set(localAgents.map((a) => a.command));
async function candidates(dir: string) {
	try {
		return (await readdir(dir)).filter((name) => commands.has(name));
	} catch (error) {
		return error instanceof Error && "code" in error && error.code === "EACCES" ? [...commands] : [];
	}
}

export async function installedAgents(dirs = directories()) {
	const paths = dirs.split(":");
	const matches = await Promise.all(paths.map(candidates));
	const locations = new Map<string, string[]>();
	for (const [index, names] of matches.entries())
		for (const name of names) {
			const list = locations.get(name) ?? [];
			list.push(paths[index]);
			locations.set(name, list);
		}
	const files = new Map(
		await Promise.all(
			[...locations].map(async ([name, folders]) => [name, await find(name, folders.join(":"))] as const),
		),
	);
	return localAgents.flatMap((agent) => {
		const file = files.get(agent.command);
		return file ? [installed(agent, file).entry] : [];
	});
}

async function findRunners(dirs: string) {
	const [npx, uvx] = await Promise.all([find("npm", dirs), find("uv", dirs)]);
	return { npx, uvx };
}

function offer(agent: RegistryAgent, tools: Awaited<ReturnType<typeof findRunners>>, target: string) {
	const { id, name: label, version, website, repository } = agent;
	return directoryRow({ id, label, version, url: website ?? repository ?? "" }, installPlan(agent, tools, target));
}

export async function offers(agents: RegistryAgent[], dirs = directories(), target = platform) {
	const tools = await findRunners(dirs);
	return agents.filter((a) => !separateOrLegacy.has(a.id)).map((agent) => offer(agent, tools, target));
}

export async function directory(dataDir: string): Promise<Listing> {
	const snapshot = await loadRegistry(dataDir).catch(() => undefined);
	if (!snapshot) return { status: "offline", entries: [] };
	const rows = await offers(snapshot.agents);
	return { status: snapshot.stale ? "cached" : "current", entries: rows.map((r) => r.entry) };
}

async function resolve(input: Program, dataDir: string) {
	const id = input.command.slice("registry:".length);
	const dirs = directories();
	const known = local.get(id);
	const file = known && (await find(known.command, dirs));
	if (known && file) return installed(known, file);
	if (separateOrLegacy.has(id)) return;
	const { agents } = await loadRegistry(dataDir);
	const agent = agents.find((a) => a.id === id);
	if (agent) return offer(agent, await findRunners(dirs), platform);
}

async function executable(plan: Plan, root: string) {
	if ("file" in plan) return plan.file;
	if ("binary" in plan) return installBinary(path.join(root, "binaries"), plan.binary);
	return installPackage(path.join(root, "packages"), plan.pkg, plan.runner);
}

function matchesLabel(label: string, base: string) {
	return (
		label === base || (label.startsWith(`${base} `) && /^(?:[2-9]|[1-9]\d{1,5})$/.test(label.slice(base.length + 1)))
	);
}

export function selectedPlan(input: Program, row: ReturnType<typeof offer> | undefined) {
	if (
		!row?.plan ||
		input.command !== `registry:${row.entry.id}` ||
		!matchesLabel(input.label, row.entry.label) ||
		input.args.length !== 1 ||
		input.args[0] !== row.entry.key
	)
		throw new Error("The ACP installation source changed. Reopen the directory and choose the agent again.");
	return row.plan;
}

export async function prepare(input: Program, dataDir: string): Promise<Program> {
	const plan = selectedPlan(input, await resolve(input, dataDir));
	const command = await executable(plan, path.join(dataDir, "geminixiang.acp"));
	const env = Object.entries(plan.env ?? {}).map(([key, value]) => `${key}=${value}`);
	return env.length
		? { label: input.label, command: "/usr/bin/env", args: [...env, command, ...plan.args] }
		: { label: input.label, command, args: plan.args };
}

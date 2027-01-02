import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
	access,
	constants,
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	readdir,
	readlink,
	realpath,
	rm,
	stat,
	symlink,
} from "node:fs/promises";
import path from "node:path";

export type Distribution = { kind: "npx" | "uvx"; package: string };
type Pin = { kind: Distribution["kind"]; name: string; version: string; spec: string };
const installing = new Map<string, Promise<string>>();
const npmPin = /^((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)@([0-9]+\.[0-9]+\.[0-9]+)$/;
const uvPin = /^([a-zA-Z0-9]+(?:[._-][a-zA-Z0-9]+)*)(?:==|@)([0-9]+\.[0-9]+\.[0-9]+)$/;

export function packagePin({ kind, package: spec }: Distribution): Pin | undefined {
	if (typeof spec !== "string" || spec.length > 256) return;
	const match = kind === "npx" ? npmPin.exec(spec) : kind === "uvx" ? uvPin.exec(spec) : null;
	if (
		!match ||
		spec.includes("..") ||
		match[2].split(".").some((number) => !Number.isSafeInteger(Number(number)) || String(Number(number)) !== number)
	)
		return;
	const [, name, version] = match;
	return { kind, name, version, spec: kind === "npx" ? spec : `${name}==${version}` };
}

async function run(runner: string, dir: string, pin: Pin) {
	const npm = pin.kind === "npx";
	const label = npm ? "npm" : "uv";
	const args = npm
		? [
				"install",
				"--prefix",
				dir,
				"--ignore-scripts",
				"--no-audit",
				"--no-fund",
				"--globalconfig=/dev/null",
				"--registry=https://registry.npmjs.org/",
				pin.spec,
			]
		: ["tool", "install", "--no-config", "--no-build", "--no-cache", "--no-python-downloads", pin.spec];
	const env = {
		HOME: dir,
		PATH: [
			path.dirname(runner),
			path.dirname(process.execPath),
			"/opt/homebrew/bin",
			"/usr/local/bin",
			"/usr/bin",
			"/bin",
		].join(path.delimiter),
		...(npm ? {} : { UV_TOOL_DIR: path.join(dir, "tools"), UV_TOOL_BIN_DIR: path.join(dir, "bin") }),
	};
	await new Promise<void>((resolve, reject) => {
		const child = spawn(runner, args, {
			cwd: dir,
			env,
			stdio: "ignore",
			shell: false,
			timeout: 180_000,
			killSignal: "SIGKILL",
		});
		child.once("error", () =>
			reject(new Error(`Could not start ${label}. Check the installed runner on This device.`)),
		);
		child.once("exit", (code, signal) => {
			if (code === 0) return resolve();
			const reason =
				signal === "SIGKILL"
					? "timed out or was killed"
					: signal
						? `stopped by ${signal}`
						: `exited with code ${code}`;
			const tip = npm
				? "Check npm and network access. Install scripts are disabled."
				: "Check uv, local Python, network access and availability of prebuilt wheels.";
			reject(new Error(`${label} ${reason} installing ${pin.spec}. ${tip}`));
		});
	});
}

async function inside(dir: string, file: string) {
	const resolved = await realpath(file);
	if (!resolved.startsWith(dir + path.sep))
		throw new Error("The installed package points outside its private directory.");
	return resolved;
}

function binName(names: string[], expected: string) {
	const name = names.length === 1 ? names[0] : names.find((value) => value === expected);
	if (!name || !/^[a-zA-Z0-9_][a-zA-Z0-9_.+-]*$/.test(name))
		throw new Error(`No unambiguous executable for ${expected}. Install the CLI on This device and check again.`);
	return name;
}

async function npmBin(dir: string, { name, version }: Pin) {
	const modules = path.join(dir, "node_modules");
	const pkg = path.join(modules, name);
	if ((await inside(dir, pkg)) !== pkg) throw new Error("Unexpected linked npm package.");
	const manifest = await inside(pkg, path.join(pkg, "package.json"));
	if (!(await stat(manifest)).isFile()) throw new Error(`Missing package metadata for ${name}.`);
	const text = await readFile(manifest, "utf8");
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error(`Invalid package metadata for ${name}.`);
	}
	if (
		!data ||
		typeof data !== "object" ||
		!("name" in data) ||
		data.name !== name ||
		!("version" in data) ||
		data.version !== version ||
		!("bin" in data)
	)
		throw new Error(`Invalid package metadata for ${name}@${version}.`);
	const base = path.basename(name);
	const bins = data.bin;
	const entries: [string, unknown][] =
		typeof bins === "string"
			? [[base, bins]]
			: bins && typeof bins === "object" && !Array.isArray(bins)
				? Object.entries(bins)
				: [];
	const names = entries.map(([key]) => key);
	const aliases = names.length > 1 && entries.every(([, value]) => value === entries[0][1]);
	const selected = binName(aliases && !names.includes(base) ? [names[0]] : names, base);
	const target = entries.find(([key]) => key === selected)?.[1];
	if (typeof target !== "string" || !target || path.isAbsolute(target) || target.split(/[\\/]/).includes(".."))
		throw new Error("Invalid npm executable path.");
	const file = await inside(pkg, path.join(pkg, target));
	if ((await realpath(path.join(modules, ".bin", selected))) !== file)
		throw new Error("The npm executable does not match the installed package.");
	return file;
}

async function executable(dir: string, pin: Pin) {
	if ((await realpath(dir)) !== dir) throw new Error("Unexpected linked package directory.");
	let file: string;
	if (pin.kind === "npx") file = await npmBin(dir, pin);
	else {
		const bin = await inside(dir, path.join(dir, "bin"));
		const name = binName(await readdir(bin), pin.name.replace(/[._-]+/g, "-").toLowerCase());
		file = await inside(dir, path.join(bin, name));
	}
	if (!(await stat(file)).isFile()) throw new Error("The installed executable is not a file.");
	await access(file, constants.X_OK);
	return file;
}

async function cached(key: string, pin: Pin) {
	const target = await readlink(key).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw new Error("Invalid ACP package cache entry.");
	});
	if (target === undefined) return;
	if (!target.startsWith(path.basename(key) + ".") || path.basename(target) !== target)
		throw new Error("Invalid ACP package cache link.");
	return executable(path.join(path.dirname(key), target), pin);
}

async function install(key: string, pin: Pin, runner: string) {
	const existing = await cached(key, pin);
	if (existing) return existing;
	const dir = await mkdtemp(`${key}.`);
	let published = false;
	try {
		await run(runner, dir, pin);
		if (pin.kind === "npx") await rm(path.join(dir, ".npm"), { recursive: true, force: true });
		const file = await executable(dir, pin);
		try {
			await symlink(path.basename(dir), key);
			published = true;
			return file;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			const winner = await cached(key, pin);
			if (!winner) throw error;
			return winner;
		}
	} finally {
		if (!published) await rm(dir, { recursive: true, force: true });
	}
}

export async function installPackage(root: string, distribution: Distribution, runner: string): Promise<string> {
	const pin = packagePin(distribution);
	if (!pin) throw new Error("Expected a registry package pinned to an exact x.y.z version.");
	if (!path.isAbsolute(root) || !path.isAbsolute(runner))
		throw new Error("The package root and runner must be absolute paths.");
	await mkdir(root, { recursive: true, mode: 0o700 });
	if (!(await lstat(root)).isDirectory()) throw new Error("Unsafe ACP package cache directory.");
	const hash = createHash("sha256").update(pin.spec).digest("hex");
	const key = path.join(await realpath(root), `${pin.kind}-${hash}`);
	const pending = installing.get(key);
	if (pending) return pending;
	const work = install(key, pin, runner);
	installing.set(key, work);
	try {
		return await work;
	} finally {
		installing.delete(key);
	}
}

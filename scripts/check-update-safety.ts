import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";

execFileSync(process.execPath, ["scripts/sync-activity.ts", "--check"]);
type Dependencies = Record<string, string>;
type Manifest = {
	version?: string;
	dependencies?: Dependencies;
	devDependencies?: Dependencies;
	peerDependencies?: Dependencies;
	optional?: boolean;
	devOptional?: boolean;
	link?: boolean;
};
const read = (file: string): Manifest => JSON.parse(readFileSync(file, "utf8"));
const packages = (file: string): Record<string, Manifest> => JSON.parse(readFileSync(file, "utf8")).packages;
const problems: string[] = [];
for (const file of globSync("**/*.{mjs,cjs}", { exclude: ["**/node_modules/**", "**/.git/**"] }))
	problems.push(`${file}: use TypeScript with ESM instead.`);

for (const file of globSync("plugins/*/package.json")) {
	const folder = path.dirname(file);
	if ("version" in read(file))
		problems.push(`${file}: remove "version". It belongs in plugin.json: any edit of package.json forces a restart.`);
	const { version } = read(path.join(folder, "plugin.json"));
	const newest = /^## \[([^\]]+)\]/m.exec(readFileSync(path.join(folder, "CHANGELOG.md"), "utf8"))?.[1];
	if (newest !== version)
		problems.push(`${folder}: plugin.json is ${version}, the newest CHANGELOG entry is ${newest}.`);
}

const lock = packages("package-lock.json");
for (const file of ["package.json", ...globSync("plugins/*/package.json")]) {
	const folder = path.dirname(file);
	const locked = lock[folder === "." ? "" : folder] ?? {};
	const wanted = read(file);
	for (const field of ["dependencies", "devDependencies", "peerDependencies"] as const)
		if (JSON.stringify(sorted(wanted[field])) !== JSON.stringify(sorted(locked[field])))
			problems.push(`${file}: ${field} differ from package-lock.json. Run npm install --ignore-scripts.`);
}

const installed = existsSync("node_modules/.package-lock.json") ? packages("node_modules/.package-lock.json") : {};
for (const [name, { version, optional, devOptional, link }] of Object.entries(lock)) {
	if (!name.startsWith("node_modules/") || link || optional || devOptional) continue;
	if (installed[name]?.version !== version)
		problems.push(`${name}: ${version} is locked, ${installed[name]?.version ?? "nothing"} is installed.`);
}

if (problems.length > 0) {
	console.error(problems.join("\n"));
	process.exit(1);
}

const changed = changedPackageFiles();
if (changed.length > 0)
	console.warn(`This update needs a restart of Pi after it is applied. Changed: ${changed.join(", ")}`);

function sorted(entries: Dependencies = {}) {
	return Object.entries(entries).toSorted(([a], [b]) => a.localeCompare(b));
}

function changedPackageFiles() {
	try {
		const files = ["package.json", ":(glob)plugins/*/package.json"];
		return execFileSync("git", ["diff", "--name-only", "origin/main", "--", ...files], { encoding: "utf8" })
			.split("\n")
			.filter(Boolean);
	} catch {
		return [];
	}
}

import { spawnSync } from "node:child_process";

const VERSION_KEPT_IN_PLUGIN_JSON_ONLY = /^version undefined is not plugin\.json's /;

const { stdout, stderr, error } = spawnSync("pi-roam", ["plugin", "check", ".", "--json"], { encoding: "utf8" });
const findings = parsed(stdout);
if (error !== undefined || findings === undefined) {
	console.error(error?.message ?? `pi-roam plugin check gave no findings: ${stderr || stdout}`);
	process.exit(1);
}

const kept = findings.filter(({ text }) => !VERSION_KEPT_IN_PLUGIN_JSON_ONLY.test(text));
for (const finding of kept) console.error(JSON.stringify(finding));
process.exit(kept.length > 0 ? 1 : 0);

function parsed(text: string) {
	try {
		const answer: unknown = JSON.parse(text);
		const list = answer && typeof answer === "object" && "findings" in answer ? answer.findings : answer;
		if (!Array.isArray(list)) return undefined;
		const items: unknown[] = list;
		return items.every(
			(item): item is { text: string } =>
				!!item && typeof item === "object" && "text" in item && typeof item.text === "string",
		)
			? items
			: undefined;
	} catch {
		return undefined;
	}
}

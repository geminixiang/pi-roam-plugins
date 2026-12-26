import { readFile, writeFile, mkdir } from "node:fs/promises";
for (const plugin of ["acp", "background-tasks"]) {
	const destination = `plugins/pi-roam-${plugin}/ui/activity`;
	for (const file of ["panel.module.css", "panel.tsx", "words.ts"]) {
		const source = await readFile(`shared/activity/${file}`, "utf8");
		if (process.argv.includes("--check")) {
			if ((await readFile(`${destination}/${file}`, "utf8")) !== source)
				throw new Error("Run node scripts/sync-activity.mjs");
		} else {
			await mkdir(destination, { recursive: true });
			await writeFile(`${destination}/${file}`, source);
		}
	}
}

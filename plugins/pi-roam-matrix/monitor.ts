import { setTimeout as pause } from "node:timers/promises";
import { connect } from "./settings.ts";
const session = process.argv[2];
if (!session) throw Error("Pass the session ID");
let cursor: string | undefined,
	wait = 1000;
const seen = new Set<string>();
while (true) {
	try {
		const batch = await (await connect(session)).poll(cursor);
		if (batch.initial) console.error("Ready. New events only. Ctrl+C to stop.");
		for (const room of batch.gaps) console.error(JSON.stringify({ gap: room }));
		for (const e of batch.events) {
			if (seen.has(e.id)) continue;
			seen.add(e.id);
			if (seen.size > 4096) seen.delete(seen.values().next().value!);
			if ("encrypted" in e || e.mentioned) console.log(JSON.stringify(e));
		}
		cursor = batch.next;
		wait = 1000;
		await pause(1000);
	} catch (e) {
		if (!(
			e instanceof TypeError ||
			e instanceof DOMException ||
			(e instanceof Error && /^Matrix HTTP (429|5\d\d)$/.test(e.message))
		)) {
			console.error("Stopped: check local permissions, Matrix configuration and access.");
			process.exit(1);
		}
		console.error(`Sync unavailable. Retrying in ${wait / 1000}s`);
		await pause(wait);
		wait = Math.min(60000, wait * 2);
	}
}

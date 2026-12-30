import { open } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { client } from "./client.ts";
export async function connect(session: string) {
	const file = await open(
		join(homedir(), ".config/pi-roam-matrix/config.json"),
		constants.O_RDONLY | constants.O_NOFOLLOW,
	);
	try {
		const s = await file.stat();
		if (!s.isFile() || s.uid !== process.getuid?.() || s.mode & 0o077) throw Error("Expected private config");
		return client(JSON.parse(await file.readFile("utf8")), session);
	} catch {
		throw Error("Check Matrix config, session ID and file permissions (0600)");
	} finally {
		await file.close();
	}
}

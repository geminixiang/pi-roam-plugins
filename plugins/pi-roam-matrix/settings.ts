import { open, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { localReader } from "./local.ts";
import { client, type Config } from "./client.ts";
export async function connect(session: string) {
	const file = await open(
		join(homedir(), ".config/pi-roam-matrix/config.json"),
		constants.O_RDONLY | constants.O_NOFOLLOW,
	);
	try {
		const s = await file.stat();
		if (!s.isFile() || s.uid !== process.getuid?.() || s.mode & 0o077) throw Error("Expected private config");
		const cfg: Config & { localTLS?: boolean } = JSON.parse(await file.readFile("utf8"));
		if (cfg.session !== session) throw Error("Session not enabled");
		const transport = cfg.localTLS
			? localReader(cfg.origin, await readFile(join(homedir(), ".config/pi-roam-matrix/local.crt"), "utf8"))
			: fetch;
		return client(cfg, session, transport);
	} catch {
		throw Error("Check Matrix config, certificate, session ID and file permissions (0600)");
	} finally {
		await file.close();
	}
}

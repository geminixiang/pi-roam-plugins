import { verifiedThread } from "../plugins/pi-roam-inbox/brief/context.ts";
import { readGitHub } from "../plugins/pi-roam-inbox/brief/github.ts";
const [url, ...options] = process.argv.slice(2);
if (!url || options.some((x) => x !== "--full")) {
	console.error("Usage: node scripts/inbox-context.ts <GitHub URL> [--full]");
	process.exitCode = 2;
} else {
	try {
		const thread = await verifiedThread(url, readGitHub(AbortSignal.timeout(90000)));
		const { body: _body, conversation, ...facts } = thread;
		console.log(
			JSON.stringify(
				options.includes("--full")
					? thread
					: {
							scope: `Metadata only. Body and ${conversation.length} discussion entries excluded. Use --full before deciding.`,
							...facts,
						},
				null,
				2,
			),
		);
	} catch (error) {
		console.error("Not verified:", error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
}

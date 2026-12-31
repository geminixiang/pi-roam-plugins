import { execFile } from "node:child_process";
import type { Call } from "./slack-flow.ts";
const script = `set -eu
exec 3<&0
key=$(yq -r .provisioning.shared_secret /data/config.yaml)
[ "\${#key}" -ge 16 ] || exit 1
printf 'header = "Authorization: Bearer %s"\\n' "$key" | curl -q -K - --noproxy '*' -fsS --max-time 30 -H 'Content-Type: application/json' "$@"`;
export const provision: Call = (route, form) =>
	new Promise((resolve, reject) => {
		if (
			!/^(whoami|login\/(start\/email|cancel\/[A-Za-z0-9_-]+|step\/[A-Za-z0-9_-]+\/fi\.mau\.slack\.login\.[a-z_]+\/user_input))$/.test(
				route,
			)
		)
			throw Error("Unknown route");
		const path = `http://127.0.0.1:29335/_matrix/provision/v3/${route}?user_id=%40owner%3Amatrix.localhost`;
		const child = execFile(
			"/opt/homebrew/bin/docker",
			[
				"--context",
				"colima-pi-matrix",
				"exec",
				"-i",
				"slack",
				"sh",
				"-c",
				script,
				"bridge",
				...(form ? ["--data-binary", "@/dev/fd/3"] : []),
				path,
			],
			{ timeout: 35000, maxBuffer: 524288 },
			(err, raw) => {
				if (err) {
					reject(Error("Bridge failure"));
					return;
				}
				try {
					resolve(JSON.parse(raw || "{}"));
				} catch {
					reject(Error("Bridge response invalid"));
				}
			},
		);
		child.stdin?.on("error", () => reject(Error("Bridge closed")));
		child.stdin?.end(form ? JSON.stringify(form) : "");
	});

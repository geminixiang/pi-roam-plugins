import { get } from "node:https";
import { X509Certificate } from "node:crypto";
export function readerPath(path: string) {
	return (
		path.startsWith("/_matrix/client/v3/") ||
		/^\/_matrix\/client\/v1\/rooms\/[^/]+\/relations\/[^/]+\/m\.thread$/.test(path)
	);
}
export function localReader(origin: string, certificate: string): typeof fetch {
	const url = new URL(origin);
	if (url.origin !== origin || url.protocol !== "https:" || url.hostname !== "127.0.0.1")
		throw Error("Local TLS requires an HTTPS origin at 127.0.0.1");
	const ca = new X509Certificate(certificate).toString();
	return (input, init) =>
		new Promise<Response>((resolve, reject) => {
			if (
				!(input instanceof URL) ||
				input.origin !== origin ||
				input.username ||
				input.password ||
				!readerPath(input.pathname) ||
				init?.method !== "GET" ||
				init.redirect !== "error"
			)
				throw Error("Local Matrix GET only");
			const req = get(
				input,
				{
					ca,
					rejectUnauthorized: true,
					agent: false,
					headers: Object.fromEntries(new Headers(init.headers)),
					signal: init.signal ?? undefined,
				},
				(res) => {
					const status = res.statusCode ?? 502;
					if (status !== 200) {
						res.resume();
						reject(Error(`Matrix HTTP ${status}`));
						return;
					}
					const chunks: Buffer[] = [];
					let size = 0;
					res.on("error", reject);
					res.on("data", (chunk: Buffer) => {
						size += chunk.length;
						if (size > 16 * 1024 * 1024) {
							res.destroy(Error("Matrix response over 16 MiB; no events returned"));
							return;
						}
						chunks.push(chunk);
					});
					res.on("end", () => resolve(new Response(Buffer.concat(chunks).toString("utf8"))));
				},
			);
			req.on("error", reject);
		});
}

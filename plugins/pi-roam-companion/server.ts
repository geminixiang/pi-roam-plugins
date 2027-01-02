import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Http, serveMarks, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { Avatar, ChosenSessions } from "./contract.ts";
import { pcmPath, pcmSource } from "./voice/pcm.ts";
import { serveVoice } from "./voice/server.ts";

export default defineFacet((host, self) => {
	serveMarks(host, [Avatar]);
	serveSelections(host, [ChosenSessions]);
	serveVoice(host);
	self.contribute(Http, {
		scripts: [pcmPath],
		csp: { "connect-src": ["wss://generativelanguage.googleapis.com", "wss://api.grok.com"] },
		routes: {
			[`GET ${pcmPath}`]: {
				public: true,
				handler: async () => ({
					kind: "bytes",
					mime: "text/javascript",
					size: pcmSource.byteLength,
					read: async (offset, length) => pcmSource.subarray(offset, offset + length),
				}),
			},
		},
	});
});

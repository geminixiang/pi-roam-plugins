import { serveCustom } from "./provider/custom-server.ts";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveLegacySessions } from "./legacy/server.ts";
import { serveAgents } from "./provider/server.ts";

export default defineFacet((host, facet) => {
	serveAgents(host, facet);
	serveCustom(host, facet);
	serveLegacySessions(host);
});

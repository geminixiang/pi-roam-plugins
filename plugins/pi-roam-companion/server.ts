import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveMarks, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { Avatar, ChosenSessions, Nickname } from "./contract.ts";
import { VoiceSessions } from "./voice/contract.ts";
import { serveVoice } from "./voice/server.ts";

export default defineFacet((host, self) => {
	serveMarks(host, [Avatar, Nickname]);
	serveSelections(host, [ChosenSessions, VoiceSessions]);
	serveVoice(host, self);
});

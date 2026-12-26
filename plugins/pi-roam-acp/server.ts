import {
	type Caller,
	type Ctx,
	defineFacet,
	invalid,
	type PiRoamPrincipal,
	type WorkspaceId,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { serveLegacySessions } from "./legacy/server.ts";
import { serveAgents } from "./provider/server.ts";

export default defineFacet((host, facet) => {
	serveAgents(host, facet);
	serveLegacySessions(host, async (...args) => {
		await checkDevice(...args);
	});
});

async function checkDevice(workspace: WorkspaceId, caller: Caller, ctx: Ctx<PiRoamPrincipal>): Promise<ThingId> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") throw invalid("args", "acp: This device is not there");
	checkMachine(device, caller, await machineAnswer(await ctx.get(Things, {}), workspace, device, caller, ctx));
	return device;
}

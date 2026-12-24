import { mayMake, PI_WORKSPACE, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { type Held, useHeldEach, useThings, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { addressOf, type Service, SERVICES } from "../catalog/services.ts";

const INFO = ["info"] as const;
const SERVER = ["status", "tools", "transport"] as const;

export type Connection = {
	readonly thing: ThingId;
	readonly server: Held<typeof McpServerKind.contract, typeof SERVER>;
};
export type Connections = {
	readonly pi: WorkspaceId;
	readonly mayAdd: boolean;
	readonly of: (service: Service) => Connection | undefined;
	readonly connected: number;
};

export function useConnections(): Connections | undefined {
	const place = useWorkspace(PI_WORKSPACE, INFO);
	const held = place.kind === "ready" ? place.held : undefined;
	const pi = held?.data.info.workspace;
	const makes = useWatch(held?.can.present?.makes);
	return useServers(pi, makes !== undefined && mayMake(makes, McpServerKind));
}

function useServers(pi: WorkspaceId | undefined, mayAdd: boolean): Connections | undefined {
	const list = useThings(pi ?? PI_WORKSPACE, { kind: McpServerKind });
	const rows = list.kind === "ready" && pi !== undefined ? list.rows : undefined;
	const params = useMemo(
		() => (pi === undefined ? [] : (rows ?? []).map(({ thing }) => ({ workspace: pi, thing }))),
		[pi, rows],
	);
	const holds = useHeldEach(McpServerKind.contract, params, SERVER);
	return useMemo(() => {
		if (pi === undefined || rows === undefined || holds.some(({ kind }) => kind === "loading")) return undefined;
		const servers = new Map<string, Connection>();
		for (const [at, hold] of holds.entries()) {
			const thing = rows[at]?.thing;
			if (hold.kind !== "ready" || thing === undefined) continue;
			const { transport } = hold.held.data;
			if (transport?.kind !== "http" || !URL.canParse(transport.url)) continue;
			const address = addressOf(transport.url);
			if (!servers.has(address)) servers.set(address, { thing, server: hold.held });
		}
		const of = (service: Service) => servers.get(addressOf(service.url));
		const connected = SERVICES.filter((service) => of(service)?.server.data.status.kind === "connected").length;
		return { pi, mayAdd, of, connected };
	}, [holds, mayAdd, pi, rows]);
}

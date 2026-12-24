import { mayMake, PI_WORKSPACE, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { type Held, useHeldEach, useThings, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { addressOf, type Service, SERVICES } from "../catalog/services.ts";

const INFO = ["info"] as const;
const SERVER = ["status", "tools", "transport"] as const;

export type Connection = {
	readonly thing: ThingId;
	readonly name: string;
	readonly server: Held<typeof McpServerKind.contract, typeof SERVER>;
};
export type Connections = {
	readonly pi: WorkspaceId;
	readonly mayAdd: boolean;
	readonly of: (service: Service) => Connection | undefined;
	readonly own: readonly Connection[];
	readonly connected: number;
};

const LISTED = new Set(SERVICES.map(({ url }) => addressOf(url)));

export function httpAddressOf({ server }: Connection): string | undefined {
	const { transport } = server.data;
	return transport?.kind === "http" && URL.canParse(transport.url) ? addressOf(transport.url) : undefined;
}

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
		const own: Connection[] = [];
		for (const [at, hold] of holds.entries()) {
			const row = rows[at];
			if (hold.kind !== "ready" || row === undefined) continue;
			const connection = { thing: row.thing, name: row.name, server: hold.held };
			const address = httpAddressOf(connection);
			if (address !== undefined && LISTED.has(address) && !servers.has(address)) servers.set(address, connection);
			else own.push(connection);
		}
		const of = (service: Service) => servers.get(addressOf(service.url));
		const all = [...servers.values(), ...own];
		const connected = all.filter(({ server }) => server.data.status.kind === "connected").length;
		return { pi, mayAdd, of, own, connected };
	}, [holds, mayAdd, pi, rows]);
}

import { useSheet } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { ConnectorsSheet } from "./connectors-sheet.tsx";
import { useConnections } from "./use-connections.ts";

const SHEET = "connectors";

export type OpenableSheet = { readonly connected: number; readonly open: () => void; readonly sheet: ReactNode };

export function useConnectorsSheet(): OpenableSheet | undefined {
	const sheet = useSheet();
	const connections = useConnections();
	if (connections === undefined) return undefined;
	return {
		connected: connections.connected,
		open: () => sheet.open(SHEET),
		sheet: sheet.isOpen(SHEET) ? <ConnectorsSheet connections={connections} onClose={() => sheet.close()} /> : null,
	};
}

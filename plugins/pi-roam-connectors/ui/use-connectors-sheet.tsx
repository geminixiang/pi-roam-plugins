import { useSheet } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { ConnectorsSheet } from "./connectors-sheet.tsx";

const SHEET = "connectors";

export type OpenableSheet = { readonly open: () => void; readonly sheet: ReactNode };

export function useConnectorsSheet(): OpenableSheet {
	const sheet = useSheet();
	return {
		open: () => sheet.open(SHEET),
		sheet: sheet.isOpen(SHEET) ? <ConnectorsSheet onClose={() => sheet.close()} /> : null,
	};
}

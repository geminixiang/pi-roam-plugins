import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useSelection, useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo } from "react";
import { VoiceSessions } from "../contract.ts";
import { recipients } from "./recipients.ts";

export function useRecipients() {
	const list = useSelection(VoiceSessions, { workspace: PI_WORKSPACE, screen: "pi.page" });
	const more = list.kind === "ready" && list.moreAfter ? list.more : undefined;
	const paging = useAction();
	useEffect(() => {
		if (more && !paging.pending && !paging.error) void paging.run(more);
	}, [more, paging]);
	const rows = list.kind === "ready" && !list.moreAfter ? list.rows : undefined;
	return useMemo(() => rows && recipients(rows), [rows]);
}

// What a coding agent asks before it acts, in the conversation and in the Inbox, with the agent's own answers.
import { Button } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import type { PermissionRequest } from "./agent-contract.ts";
import { Change } from "./rows.tsx";
import styles from "./session-view.module.css";

type Props = RequestFormProps<Static<typeof PermissionRequest.input>, Static<typeof PermissionRequest.answer>>;

export function PermissionForm(form: Props) {
	const { input, canAnswer, pending, refreshing, status } = form;
	const { title, detail, changes, answers } = input;
	return (
		<div className={styles.permission} data-acp-permission={status}>
			{status !== "open" || detail === "" || detail === title ? null : <pre className={styles.detail}>{detail}</pre>}
			{(status === "open" ? changes : []).map((change) => (
				<Change change={change} key={change.path} />
			))}
			{status !== "open" ? null : (
				<div className={styles.answers}>
					{answers.map(({ id, name, allows }) => (
						<Button
							disabled={!canAnswer || pending || refreshing}
							hierarchy={allows ? "primary" : "secondary"}
							key={id}
							onClick={() => void form.answer({ choice: id })}
						>
							{name}
						</Button>
					))}
				</div>
			)}
		</div>
	);
}

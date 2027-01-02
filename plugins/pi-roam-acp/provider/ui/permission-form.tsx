import { Button } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { Change } from "../../ui/file-change.tsx";
import styles from "../../ui/file-change.module.css";
import type { CustomPermissionRequest } from "../custom-permission.ts";

type Props = RequestFormProps<
	Static<typeof CustomPermissionRequest.input>,
	Static<typeof CustomPermissionRequest.answer>
>;

export function PermissionForm(form: Props) {
	const { input, canAnswer, pending, refreshing, status } = form;
	const { title, detail, changes, answers } = input;
	const [error, setError] = useState<string>();
	return (
		<div className={styles.permission} data-acp-permission={status}>
			{status !== "open" || detail === "" || detail === title ? null : <pre className={styles.detail}>{detail}</pre>}
			{(status === "open" ? changes : []).map((change, index) => (
				<Change change={change} key={`${change.path}-${index}`} />
			))}
			{error === undefined ? null : <ErrorLine text={error} />}
			{status !== "open" ? null : (
				<div className={styles.answers}>
					{answers.map(({ id, name, allows }) => (
						<Button
							disabled={!canAnswer || pending || refreshing}
							hierarchy={allows ? "primary" : "secondary"}
							key={id}
							onClick={() => {
								setError(undefined);
								void form.answer({ choice: id }).catch((err: unknown) => {
									setError(err instanceof Error ? err.message : String(err));
								});
							}}
						>
							{name}
						</Button>
					))}
				</div>
			)}
		</div>
	);
}

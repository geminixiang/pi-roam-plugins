import { useMemo } from "react";
import { differing } from "../acp/diff.ts";
import type { FileChange } from "../acp/types.ts";
import styles from "./file-change.module.css";

export function Change({ change }: { readonly change: FileChange }) {
	const { removed, added } = useMemo(() => differing(change), [change]);
	return (
		<figure className={styles.change}>
			<figcaption>{change.path}</figcaption>
			<pre>
				{removed.map((line, at) => (
					<del key={`-${at}`}>{line}</del>
				))}
				{added.map((line, at) => (
					<ins key={`+${at}`}>{line}</ins>
				))}
			</pre>
		</figure>
	);
}

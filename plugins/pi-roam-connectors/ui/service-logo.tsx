import { LOGO_VIEW_BOX, LOGOS } from "../catalog/logos.ts";
import type { ServiceId } from "../catalog/services.ts";
import styles from "./connectors.module.css";

export function ServiceLogo({ service }: { readonly service: ServiceId }) {
	return (
		<svg aria-hidden className={styles.logo} viewBox={LOGO_VIEW_BOX}>
			<path d={LOGOS[service]} />
		</svg>
	);
}

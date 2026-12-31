import type { Motion } from "./motion.ts";
import styles from "./props.module.css";
export function Prop({ motion, animate }: { motion: Motion; animate: boolean }) {
	const moving = animate ? styles.moving : undefined;
	const ink = "#394857";
	const paw = "#fff1dd";
	switch (motion) {
		case "searching":
			return (
				<g data-prop="magnifier" className={moving} stroke={ink}>
					<path d="M49 43l11 13" strokeWidth="7" />
					<path d="M49 43l11 13" stroke="#c9874e" strokeWidth="3" />
					<circle cx="42" cy="35" r="12" fill="#ade4fa" fillOpacity=".32" strokeWidth="3.5" />
					<path d="M34 34q1-6 7-7" stroke="#fff" strokeWidth="3" fill="none" />
					<ellipse cx="53" cy="51" rx="5" ry="4" fill={paw} />
				</g>
			);
		case "bash":
			return (
				<g data-prop="laptop" className={moving} stroke={ink}>
					<g data-hand="left">
						<ellipse cx="12" cy="51" rx="6" ry="5" fill={paw} />
					</g>
					<g data-hand="right">
						<ellipse cx="52" cy="51" rx="6" ry="5" fill={paw} />
					</g>
					<path d="M13 59l-2-15q0-3 3-3h36q3 0 3 3l-2 15Z" fill="#53677e" />
					<path d="M8 58h48l-3 4H11Z" fill="#c9d6de" />
					<path d="M24 46l5 4-5 4" stroke="#9ef1c8" strokeWidth="3" fill="none" />
					<path data-cursor="" d="M34 54h7" stroke="#fff" strokeWidth="3" />
				</g>
			);
		case "reading":
			return (
				<g data-prop="book" className={moving} stroke="#624d46">
					<path d="M10 43q11-3 22 4 11-7 22-4v15q-11-2-22 4-11-6-22-4Z" fill="#fff4d7" />
					<path d="M32 48v13M9 57q12-2 23 4 11-6 23-4" fill="none" stroke="#497e75" strokeWidth="3" />
					<path d="M17 48l8 2m-8 2 8 2m14-4 8-2m-8 6 8-2" fill="none" stroke="#b18a60" />
					<path data-page="" d="M32 47q8-6 14-6v13q-7 0-14 6Z" fill="#fffdf1" stroke="#bf9060" />
					<circle cx="10" cy="52" r="4" fill={paw} />
					<circle cx="54" cy="52" r="4" fill={paw} />
				</g>
			);
		case "writing":
		case "replying":
		case "transcribing":
			return (
				<g data-prop="pencil" className={moving} stroke={ink}>
					<path d="M18 59h25" strokeWidth="3" />
					<g data-pencil="">
						<path d="M35 57l3-9 17-17q2-2 6 2t1 6L45 56Z" fill="#ffca57" />
						<path d="M38 49l7 7-10 2Z" fill={paw} />
						<path d="M52 34l7 7" stroke="#ee8780" strokeWidth="5" />
						<ellipse cx="48" cy="49" rx="6" ry="5" fill={paw} />
					</g>
				</g>
			);
		case "compacting":
			return (
				<g data-prop="folder" className={moving} stroke="#885a33">
					<path d="M11 58V40h15l5 5h21v14Z" fill="#e79d46" />
					<rect data-page="" x="19" y="38" width="27" height="20" rx="2" fill="#fff6dd" />
					<path d="M12 60 8 47h48l-4 13Z" fill="#ffda76" />
				</g>
			);
		case "thinking":
			return (
				<g data-prop="bulb" className={moving} stroke="#895e34">
					<path d="M48 17a8 8 0 1 1 10 0l-1 5h-8Z" fill="#ffdf72" />
					<path d="M51 25h4M53 20v-7m-2-2 2 2 2-2" fill="none" />
					<path d="M39 9h2m2-7 2 2" stroke="#edac32" strokeWidth="3" />
				</g>
			);
		case "tools":
			return (
				<g data-prop="wrench" className={moving} stroke={ink}>
					<path d="M38 55l11-11a9 9 0 0 1 10-12l-6 6 4 4 6-6a9 9 0 0 1-9 12L43 60q-6 2-5-5Z" fill="#acccdb" />
					<circle cx="46" cy="54" r="4" fill={paw} />
				</g>
			);
		case "sleep":
			return (
				<g data-prop="zzz" className={moving} stroke="#554f7c" fill="none" strokeWidth="3.2">
					<path d="M42 14h8l-8 9h8M54 3h7l-7 7h7" stroke="#fffaf4" strokeWidth="6" />
					<path d="M42 14h8l-8 9h8M54 3h7l-7 7h7" />
				</g>
			);
		default:
			return null;
	}
}

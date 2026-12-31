import { Prop } from "./props.tsx";
import type { Motion } from "./motion.ts";
import type { Ref } from "react";
function Silhouette({ kind }: { kind: string }) {
	switch (kind) {
		case "fox":
			return (
				<>
					<path
						fill="#e89b66"
						stroke="#ad6546"
						d="M7 30C5 19 7 7 11 7Q15 6 24 17Q32 15 40 17C48 8 51 6 54 7Q60 10 57 30L61 39C61 49 42 58 32 58S3 49 3 39Z"
					/>
					<path fill="#a85e49" d="M11 25L12 13L20 20ZM53 25L52 13L44 20Z" />
					<path fill="#fff1d9" d="M4 39Q15 33 32 44Q49 33 60 39C60 48 41 57 32 57S4 48 4 39" />
				</>
			);
		case "cat":
			return (
				<>
					<path
						fill="#c2bdd7"
						stroke="#827994"
						d="M7 29Q6 10 10 9Q14 7 24 16Q32 14 40 16Q51 7 54 9Q58 10 57 29C68 49 52 58 32 58S-4 49 7 29Z"
					/>
					<path fill="#edb5b1" d="M11 24L12 14L20 20ZM53 24L52 14L44 20Z" />
					<path stroke="#948aa9" strokeWidth="4" d="M27 17L28 22M37 17L36 22" />
					<path stroke="#695f77" d="M10 39L3 38M10 44L4 46M54 39L61 38M54 44L60 46" />
				</>
			);
		case "bunny":
			return (
				<>
					<path
						fill="#fff1e6"
						stroke="#bd9187"
						d="M15 25C3 -2 26 -8 28 21H36C39 -8 61 0 49 25C69 41 58 59 32 59S-5 41 15 25Z"
					/>
					<path fill="#f1b5ad" d="M18 23C10 3 22 3 23 22ZM46 23C54 3 42 3 41 22Z" />
				</>
			);
		case "bear":
			return (
				<g stroke="#996b54" fill="#d5a57c">
					<circle cx="15" cy="20" r="11" />
					<circle cx="49" cy="20" r="11" />
					<circle cx="15" cy="20" r="5" fill="#996b54" />
					<circle cx="49" cy="20" r="5" fill="#996b54" />
					<path d="M5 39C5 24 17 15 32 15S59 24 59 39Q59 58 32 58T5 39Z" />
					<ellipse cx="32" cy="43" rx="11" ry="9" fill="#ffdfb9" stroke="none" />
				</g>
			);
		case "puppy":
			return (
				<>
					<path fill="#f4cb8f" stroke="#a37351" d="M8 37C8 17 19 11 32 11S56 17 56 37Q58 58 32 58T8 37Z" />
					<path
						fill="#b97950"
						stroke="#8f593e"
						d="M21 14C11 5 2 23 2 37Q3 48 12 41Q15 23 21 14ZM43 14C53 5 62 23 62 37Q61 48 52 41Q49 23 43 14Z"
					/>
					<path fill="#fff1d6" d="M29 20Q32 14 35 20L37 35C49 43 40 52 32 50C24 52 15 43 27 35Z" />
					<path fill="#ed8b86" stroke="#985953" d="M28 44V48C28 55 36 55 36 48V44Z" />
				</>
			);
		case "panda":
			return (
				<g fill="#464856">
					<circle cx="14" cy="17" r="11" />
					<circle cx="50" cy="17" r="11" />
					<path fill="#fffaf0" stroke="#545461" d="M5 39C5 24 15 12 32 12S59 24 59 39Q59 58 32 58T5 39Z" />
					<ellipse cx="20" cy="35" rx="8" ry="10" transform="rotate(32 20 35)" />
					<ellipse cx="44" cy="35" rx="8" ry="10" transform="rotate(-32 44 35)" />
				</g>
			);
		case "penguin":
			return (
				<>
					<path
						fill="#50728a"
						stroke="#385369"
						d="M5 40Q6 14 27 11L23 5Q34 5 36 11Q58 14 59 40Q60 59 32 59T5 40Z"
					/>
					<path fill="#f4fbf6" d="M32 28C23 13 10 26 10 41Q10 56 32 56T54 41C54 26 41 13 32 28Z" />
				</>
			);
		case "owl":
			return (
				<>
					<path
						fill="#b17e68"
						stroke="#80584c"
						d="M7 25L6 9Q14 10 21 16Q32 12 43 16Q50 10 58 9L57 25C67 48 50 58 32 58S-3 48 7 25Z"
					/>
					<path fill="#f8dfb3" d="M32 30C25 15 8 22 8 36Q8 51 32 55Q56 51 56 36C56 22 39 15 32 30Z" />
					<g fill="#f0ba60" stroke="#885b42">
						<circle cx="21" cy="36" r="8" />
						<circle cx="43" cy="36" r="8" />
					</g>
				</>
			);
		case "axolotl":
			return (
				<>
					<path
						fill="#ee819a"
						stroke="#ba5979"
						d="M16 47Q1 50 3 43L10 39Q-3 33 3 28L12 31Q1 13 10 12L20 25H44L54 12Q63 13 52 31L61 28Q67 33 54 39L61 43Q63 50 48 47Z"
					/>
					<path fill="#ffd1dc" stroke="#bf718b" d="M10 40C10 27 18 18 32 18S54 27 54 40Q54 56 32 56T10 40Z" />
					<path fill="none" stroke="#ffeff3" strokeWidth="3" d="M21 26Q24 23 28 23" />
				</>
			);
		default:
			return (
				<>
					<path
						fill="#a3dfc3"
						stroke="#518f7b"
						d="M3 43C3 32 13 15 31 15C50 15 59 29 61 42C63 55 49 59 32 59S3 56 3 43Z"
					/>
					<path fill="#79c2aa" d="M5 48Q14 55 33 54Q53 54 60 44Q60 58 32 58Q9 58 5 48" />
					<path fill="#86bd75" stroke="#497e59" d="M31 16C31 6 40 2 49 4C48 13 41 18 31 16Z" />
					<path fill="none" stroke="#497e59" d="M31 17Q34 12 40 10M31 17Q30 11 25 9" />
					<path stroke="#daf7dc" strokeWidth="4" d="M15 29Q17 26 21 24" />
				</>
			);
	}
}

export function Avatar({
	kind,
	size = 32,
	svgRef,
	motion,
	animate = false,
}: {
	kind: string;
	size?: number;
	motion?: Motion;
	animate?: boolean;
	svgRef?: Ref<SVGSVGElement>;
}) {
	return (
		<svg
			ref={svgRef}
			width={size}
			height={size}
			viewBox="0 0 64 64"
			fill="#43383b"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<Silhouette kind={kind} />
			<g transform={kind === "bunny" ? "translate(0 3)" : undefined}>
				{motion === "sleep" ? (
					<path
						fill="none"
						stroke={kind === "panda" ? "#fffaf0" : "#493e46"}
						strokeWidth="3"
						d="M17 36q4 4 8 0M39 36q4 4 8 0"
					/>
				) : (
					<g fill={kind === "panda" ? "#fffaf0" : undefined}>
						<ellipse data-eye="" cx="21" cy="36" rx="2.6" ry="3.3" />
						<ellipse data-eye="" cx="43" cy="36" rx="2.6" ry="3.3" />
					</g>
				)}
				<ellipse fill="#f09491" cx="15" cy="42" rx="4.4" ry="2.8" />
				<ellipse fill="#f09491" cx="49" cy="42" rx="4.4" ry="2.8" />
				{kind === "penguin" ? (
					<path data-mouth="" fill="#ffc262" stroke="#cd843f" d="M25 41Q32 35 39 41Q32 49 25 41Z" />
				) : kind === "owl" ? (
					<path data-mouth="" fill="#955431" d="M28 40Q32 37 36 40L32 47Z" />
				) : kind === "puppy" ? (
					<path data-mouth="" d="M27 39Q32 36 37 39Q37 43 32 45Q27 43 27 39" />
				) : kind === "bear" || kind === "fox" || kind === "panda" ? (
					<path data-mouth="" d="M28 40C28 37 36 37 36 40Q32 47 28 40" />
				) : kind === "cat" || kind === "bunny" ? (
					<path data-mouth="" fill="none" stroke="#43383b" d="M27 42Q30 46 32 41Q34 46 37 42" />
				) : (
					<path data-mouth="" fill="none" stroke="#43383b" strokeWidth="2.5" d="M28 41Q32 46 36 41" />
				)}
			</g>
			{motion && <Prop motion={motion} animate={animate} />}
		</svg>
	);
}

import { arr, editor, type IdOf, method, num, obj, oneOf, type Static, str, viewer } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "../i18n/messages.ts";
import { acpPlugin } from "../plugin.ts";

export const Program = obj({ label: str(), command: str(), args: arr(str()) });
export type Program = Static<typeof Program>;
export const CustomLaunch = obj({ thing: str(), device: str(), agent: oneOf("custom"), program: Program, mode: str() });
export type CustomLaunch = Static<typeof CustomLaunch>;
export const CustomAgentKind = acpPlugin.thing("custom-agent", {
	implements: ModelProvider,
	version: 1,
	make: { atLeast: editor, for: "people" },
	input: Program,
	state: { label: str(), mode: str(), modes: arr(obj({ value: str(), name: str() })) },
	methods: {
		setMode: method(obj({ mode: str({ max: 200 }) })),
		learned: method(obj({ model: str({ max: 500 }), size: num() })),
	},
	ticks: {
		configure: { label: messages.message("tickConfigure"), gives: ["setMode"], for: "people" },
		report: { label: messages.message("tickReport"), gives: ["learned"], for: "agents", atLeast: viewer },
	},
});
export type CustomAgentId = IdOf<typeof CustomAgentKind>;
export const CustomAgentId = str<CustomAgentId>();

const secret =
	/(?:^|[\s?&_.-])(?:api[_-]?key|access[_-]?key|token|secret|password|passwd|auth(?:orization)?|cookie|credential|private[_-]?key|bearer)(?:$|[=:\s_-])|(?:^|[=:\s])(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AIza|AKIA|eyJ\w+\.)|:\/\/[^/\s]+@|-----BEGIN .*PRIVATE KEY/i;
export function programIssue({ label, command, args }: Program): "secret" | "command" | "line" | undefined {
	if (
		!label.trim() ||
		!command.trim() ||
		(!command.startsWith("/") && !/^[a-zA-Z0-9_][a-zA-Z0-9_.+-]*$/.test(command))
	)
		return "command";
	const fields = [label, command, ...args];
	if (fields.some((value) => /[\r\n\0]/.test(value))) return "line";
	if (fields.some((value) => secret.test(value) || /^[a-zA-Z_]\w*=/.test(value))) return "secret";
	return undefined;
}

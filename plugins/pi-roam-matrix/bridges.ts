export const localOwner = "@owner:matrix.localhost";
export const slack = { id: "slack", name: "Slack", bot: "@slackbot:matrix.localhost", protocol: "slackgo" } as const;
export const bridges = [slack];
export function bridgeFor(bot: string | undefined) {
	return bridges.find((b) => b.bot === bot);
}
export function managementRoom(bot: string | undefined) {
	const bridge = bridgeFor(bot);
	return bridge ? `${bridge.name} Bridge 管理聊天室` : undefined;
}

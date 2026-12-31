# Connectors

Connect Notion, Linear, Sentry and other services to [Pi Roam](https://pi.dev/roam) from cards, over their official MCP servers.

## Use

1. Install [pi-roam-plugins](../../README.md#install). Needs Pi Roam 1.10 or newer.
2. Press **Connectors** under the message field in a new chat or in the sidebar.
3. Press **Connect** on a service, then **Sign in** and finish in the browser.

Pi's own models can then use the service in every session.

## Good to know

- Servers load when you open Connectors. The title shows how many are connected, including servers you added yourself, even while you search.
- Only servers run by the service itself are listed. Add any other with **Another MCP server** at the end of the list.
- Pi Roam keeps the sign-in. This plugin never sees it.
- Servers you added yourself stand at the top, with their status and **Sign in**.
- **Manage** opens the server's Settings: its tools, sign out, remove.
- ACP agents (Claude Code, Codex, Antigravity) don't get these tools.
- Figma, GitHub, Slack, Asana and HubSpot run official servers too, but Pi Roam can't sign in there by itself, so they aren't listed.

## Develop

See [Develop](../../README.md#develop) for setup.

| Folder     | What it holds                                 |
| ---------- | --------------------------------------------- |
| `catalog/` | The services, their addresses and their logos |
| `ui/`      | The button, the sheet and the cards           |
| `i18n/`    | The texts                                     |

`test/live/` connects Hugging Face for real and lets a session's model call it. It needs the network and the packages of an installed Pi Roam, so `npm test` leaves it out.

Before adding a service, check that the address is the service's own and that **Sign in** reaches its sign-in page.

## Credits

Logos from [Simple Icons](https://simpleicons.org) (CC0). They are trademarks of their owners.

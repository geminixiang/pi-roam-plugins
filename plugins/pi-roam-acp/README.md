# ACP agents

Claude Code, Codex and Antigravity in the model picker of [Pi Roam](https://pi.dev/roam)'s own chat, over the [Agent Client Protocol](https://agentclientprotocol.com) (ACP).

## Set up

1. Install the agent you want on each machine where you want to run it, and sign in there: `claude`, `codex` or `agy`.
2. Install [pi-roam-plugins](../../README.md#install). Needs Pi Roam 1.12 or newer.
3. Start a new chat in Pi Roam. Under the message field, press the agent to add it. Do this once per agent.
4. Choose a folder, press the agent again, and pick one of its models.

Claude Code and Codex need `npm`: the first run on each machine fetches a small adapter for each (18 to 60 MB).

## What it does

- Uses Pi's own chat: the same messages, steps, attachments, context, cache and cost.
- Uses the programs and logins you already have. It never reads or stores a login.
- Runs the agent in the chat folder on its selected machine. Add or refresh the provider in a project to discover models on that project's default machine.
- Routes the agent's permission requests to your chat and Inbox. Existing rules in the agent still apply.
- Lets you change agents in the middle of a chat. The new one is told what was said before.
- Tries to resume the external session after a restart. See the limits below.

The picker uses the effort choices reported when the agent is added or refreshed. For example, `low`, `medium` and `high` do not imply `max`. Pi maps an older unsupported selection to an available level. The list is per agent; a CLI may further restrict an individual model.

## If a turn stops

After Pi sends a prompt, a broken connection does not tell us whether the agent already acted. The provider stops the turn instead of letting Pi automatically retry it. Check the file, service or other destination before asking again. A recorded interruption separates the next prompt from the failed one, including after a worker restart. This is not an exactly-once guarantee for a manual retry, a crash or an agent’s own retries. A refusal or a token or turn limit is not a successful answer.

## Good to know

- The agent works with its own tools and rules. Pi's tools, skills and instructions don't apply to it.
- On **This device**, new local providers default to **Allow everything (YOLO)**. This lets the agent edit files and run commands without asking. Remote folders never inherit this bypass. They use **Default** for Claude Code and Antigravity, **Read only** for Codex unless you select another supported native mode. A CLI can allow actions without asking in its own mode.
- A mode belongs to the agent and counts in every chat with it, from your next message on.
- Agents use the selected machine's programs, files and login. Choose a new chat if you switch machines or folders. The native launcher uses a POSIX shell and, for Claude Code and Codex, `npx` with pinned adapters and installation scripts disabled. Windows hosts are not supported by this launcher.
- Codex and Antigravity report no cost, so Pi shows $0.00 for them.
- What you send while an agent works reaches it when its turn is over.
- The standalone ACP tools remain local. When Pi delegates through those tools, each message uses the matching agent in the calling session. **Allow everything** also answers ACP permission requests for these turns, preferring a one-time grant. If no single visible provider matches, the plugin does not auto-approve. A change takes effect on the next message, not a pending question. Direct messages in the old session view do not inherit automatic approval.
- Chats made with version 0.1 stay under **ACP Agent (old chats)** and still work.

## What survives a switch

Pi owns the transcript. Each agent has its own external session. In native chat, the plugin scopes new response IDs to the provider, Pi provider session, conversation, machine and working folder. A fork gets its own external session. When compaction hides the ID, the plugin reads Pi’s recorded entries back to the most recent matching response, stopping at a reset or an inherited entry. Older IDs can be migrated only from a local entry; those IDs did not record the folder.

The shared client tries `session/resume`, then `session/load` when supported. It ignores replayed events. If neither restores the session, native chat starts fresh with the available Pi context. A standalone or delegated session reports the failure instead of silently starting over without its history.

Handoff uses the available user and assistant text (up to the last 200,000 characters of prior history, with an omission count), not private reasoning, historical attachments, or raw tool output. Other Pi tools are represented by name and success or failure. New images require an agent that accepts images. A queued message is not acknowledged on enqueue. A lost connection cannot prove whether an external action already ran: check its result before repeating it.

## Develop

See [Develop](../../README.md#develop) for setup.

| Path                                                            | What it holds                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `plugin.ts`, `contract.ts`, `server.ts`, `worker.ts`, `web.tsx` | Pi Roam plugin entrypoints                                                      |
| `acp/`                                                          | ACP client, process pipe, CLI/adapter lookup, types                             |
| `provider/`                                                     | Native Pi chat provider (`server`, `worker`, `store`, `stream-response`, `ui/`) |
| `ui/`                                                           | Shared UI (`file-change`)                                                       |
| `i18n/`                                                         | Translations (`en`, `zh-Hant`)                                                  |
| `legacy/`                                                       | Standalone sessions, delegated tools and their UI                               |

`npm test` includes the server tests with stand-in agents. They need no login. `npm run test:server` runs just the server suite. It checks the native provider with a synthetic side effect followed by a lost reply, as well as delegated sessions.

## Delegated activity

ACP sessions started as things in the current chat appear above the composer. Select a name to open its conversation and review any permissions there. Stop cancels an active run; archive hides a resting session from the activity list, not its transcript. Sending a new turn makes it visible again. The chip does not aggregate agents from unrelated workspaces or native provider chats.

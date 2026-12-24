# Coding agents

Sessions of Claude Code, Codex and Antigravity in [Pi Roam](https://pi.dev/roam), beside your Pi sessions.

## Set up

1. Install the agent you want on the machine your Pi runs on, and sign in there: `claude`, `codex` or `agy`.
2. Install [pi-roam-plugins](../../README.md#install). Needs Pi Roam 1.10 or newer.
3. In Pi Roam, open the menu beside **New**, choose **Coding agent**, then pick the agent and a folder.

Claude Code and Codex need `npm`: the first session fetches a small adapter for each (18 to 60 MB).

## What it does

- Uses the programs and logins you already have. It never reads or stores a login.
- Looks and works like a Pi session: the same messages, steps, copy and quote.
- Shows the agent's own models, thinking levels and modes below the message field.
- Shows how full the context is, the cache hit rate and the cost there too, where the agent reports them. Codex and Antigravity report no cost.
- Asks you before the agent edits or runs something, as the agent's own mode decides.
- Keeps working when you close the page. The result is there when you come back.
- Lets Pi hand work over: ask it to "have Codex review this folder".

## Good to know

- Agents run with your rights on this machine. Only people who may use **This device** in Pi Roam can start one.
- An idle agent is let go after 10 minutes. Your next message starts it again where it was.
- If Pi Roam restarts while an agent works, that turn is lost.
- Text only for now: no images or files in a message.

## Develop

See [Develop](../../README.md#develop) for setup.

| File                                  | What it holds                                     |
| ------------------------------------- | ------------------------------------------------- |
| `contract.ts`                         | What a session is                                 |
| `programs.ts`                         | Finds each agent's program and adapter            |
| `agent-run.ts`                        | One agent at work, over the Agent Client Protocol |
| `runs.ts`                             | All agents at work, independent of any page       |
| `store.ts`, `server.ts`               | What is kept, and who may do what                 |
| `session-*.tsx`, `option-pickers.tsx` | The page                                          |
| `rows.tsx`, `groups.ts`               | The transcript's rows                             |
| `figures.tsx`, `usage.ts`             | The figures below the message field               |
| `worker.ts`                           | Pi's tools                                        |

`npm test` runs against a stand-in agent, so it needs no login. `test/server.test.ts` needs the packages of an installed Pi Roam: with the ones from npm, the test server can't build plugins that use a built-in plugin's contract.

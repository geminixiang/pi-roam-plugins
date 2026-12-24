# ACP agents

Claude Code, Codex and Antigravity in the model picker of [Pi Roam](https://pi.dev/roam)'s own chat, over the [Agent Client Protocol](https://agentclientprotocol.com) (ACP).

## Set up

1. Install the agent you want on the machine your Pi runs on, and sign in there: `claude`, `codex` or `agy`.
2. Install [pi-roam-plugins](../../README.md#install). Needs Pi Roam 1.10 or newer.
3. Start a new chat in Pi Roam. Under the message field, press the agent to add it. Do this once per agent.
4. Choose a folder, press the agent again, and pick one of its models.

Claude Code and Codex need `npm`: adding them fetches a small adapter for each (18 to 60 MB).

## What it does

- Uses Pi's own chat: the same messages, steps, attachments, context, cache and cost.
- Uses the programs and logins you already have. It never reads or stores a login.
- Lets the agent do everything without asking, unless you pick another mode. The mode is a dropdown beside the model, and on the start screen.
- In a mode that asks, it asks you in the chat and in the Inbox.
- Lets you change agents in the middle of a chat. The new one is told what was said before.
- Goes on with the agent's own session after a restart.

## Good to know

- The agent works with its own tools and rules. Pi's tools, skills and instructions don't apply to it.
- **Allow everything (YOLO)** is the default: the agent edits files and runs commands on this machine without asking. Pick another mode for work you want to check first.
- A mode belongs to the agent and counts in every chat with it, from your next message on.
- Agents run with your rights on this machine. Only people who may use **This device** can add one.
- Codex and Antigravity report no cost, so Pi shows $0.00 for them.
- What you send while an agent works reaches it when its turn is over.
- Chats made with version 0.1 stay under **ACP Agent (old chats)** and still work.

## Develop

See [Develop](../../README.md#develop) for setup.

| File                                    | What it holds                                     |
| --------------------------------------- | ------------------------------------------------- |
| `contract.ts`                           | What a session is                                 |
| `programs.ts`                           | Finds each agent's program and adapter            |
| `agent-run.ts`                          | One agent at work, over the Agent Client Protocol |
| `agent-*.ts`, `respond.ts`, `bridge.ts` | The agents as models of Pi's chat                 |
| `step-card.tsx`, `permission-form.tsx`  | A step and a question in Pi's chat                |
| `runs.ts`                               | All agents at work, independent of any page       |
| `store.ts`, `server.ts`                 | What is kept, and who may do what                 |
| `session-*.tsx`, `option-pickers.tsx`   | The page                                          |
| `rows.tsx`, `groups.ts`                 | The transcript's rows                             |
| `figures.tsx`, `usage.ts`               | The figures below the message field               |
| `worker.ts`                             | Pi's tools                                        |

`npm test` runs against a stand-in agent, so it needs no login. `test/server.test.ts` needs the packages of an installed Pi Roam: with the ones from npm, the test server can't build plugins that use a built-in plugin's contract.

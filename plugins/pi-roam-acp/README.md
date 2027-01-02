# ACP agents

Use local [ACP v1 stdio](https://agentclientprotocol.com/protocol/v1/transports) agents in [Pi Roam](https://pi.dev/roam) chat and native subagents. Claude Code, Codex and Antigravity also have built-in launchers.

## Add a local ACP agent

1. In a new chat, choose **Add ACP agent**. Search by name. Claude Code, Codex and Antigravity have their own shortcuts. No command or arguments to enter.
2. Check the executable path or installation source, then add the agent. Only the Pi owner can do this. Opening the list checks for executable files on **This device** without launching them, downloading packages or sending your inventory anywhere. The installed section checks names, not versions or login status.
3. Adding starts the selected program in a temporary folder for ACP discovery. Sign in with the vendor if required. Choose the chat folder and a model (or **default** when the agent has no model list). If you add the same agent for another permission mode, Pi suggests a distinct provider label such as **OpenCode 2**. Existing providers keep their programs, names and permission settings.

The picker reads the [official stable ACP Registry](https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json) on demand. Local discovery runs independently: you can select and start an installed agent before the network responds. The registry shares a one-hour cache across workspaces on this Pi. The request sends no local inventory or conversation data. When refresh fails, the picker marks the last valid copy as cached. With no copy, recognized local agents are still available. Existing providers do not need the registry to start and are not automatically upgraded. Registry metadata is adapted under [Apache 2.0](REGISTRY-LICENSE).

New entries appear without a plugin release. The [registry format](https://github.com/agentclientprotocol/registry/blob/main/FORMAT.md) describes distribution artifacts, not trusted commands on your PATH. Only reviewed local launchers are detected by name. Remote entries cannot select arbitrary local commands or override their arguments. Both generations of Kimi use `kimi`, so the path alone cannot distinguish them. The OpenCode legacy ID is folded into OpenCode; the three dedicated shortcuts remain separate.

**Installation:** Pi prefers an existing CLI from its PATH or common local bin folders. Otherwise it offers pinned npm or Python packages when npm or uv is present, or selected macOS/Linux binaries with a pinned SHA-256. A changed source, version, checksum or launch plan invalidates a pending selection. Unsupported platforms, unrecognized environment settings and unverified binaries require a vendor install; a new CLI without a reviewed local launcher needs a supported distribution. Installs stay under Pi’s data directory; they do not replace global CLIs. Package install scripts, Python source builds and automatic Python downloads are disabled. Transitive dependencies are not pinned. Some tools need extra files, vendor installers, a compatible Python, or an archive format supported by the system tar. If installation isn’t available or fails, use the project link to install, then check again. Links and packages are third-party software.

**New local providers default to YOLO.** Pi selects a recognized native full-access mode if offered and approves ACP permission requests automatically, preferring a one-time grant. Without an allow option, Pi cannot grant the request. YOLO does not override a CLI’s own policy or sign it in. Only add programs you trust and restrict access to trusted workspaces: a person who can steer a session with provider and machine access can cause local commands to run. This is not a sandbox. Switch the provider to **Ask for permission** to handle ACP requests through Pi's native approval cards instead. A changed mode applies to the next turn, not an action already in flight. Refresh and restart preserve the saved choice.

Directory and legacy custom providers on local YOLO turns offer ACP text-file and terminal callbacks bound to that running session. File callbacks accept absolute workspace paths to ordinary files in existing directories, up to 1 MiB. A terminal starts in the workspace, but its commands have the host account's rights. At most 16 terminals per session, each with a bounded output tail (up to 1 MiB and explicit truncation metadata). Their Ask mode does not advertise those callbacks. Agents may also have their own tools independent of these callbacks.

Compatibility is negotiated, not inferred from a product name. The client handles classic model and mode lists and current select-style config options, streaming, permission requests, cancellation, optional image prompts and advertised resume/load. It does not provide agent-specific login screens, arbitrary config widgets, elicitation, MCP passthrough, HTTP-only transports or ACP v2 preview. Configure MCP servers in the external agent. Directory and custom agents are local POSIX only: remote selections fail rather than silently using this computer. OpenCode 1.19.6 was exercised against a local test model, not a paid account.

## Built-in launchers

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

## Usage and cost

Open the **$** figure under the composer to see **ACP usage** inline from the native `pi.usage` ledger, including subagents, by ACP model. The session worker reads the native ledger when session spend changes. The composer follows the resulting ACP rows, so it does not send a separate snapshot request for every response. Opening the popup does not fetch data. If opened before the first snapshot, reopen once it is ready. The section only appears with ACP records. It always covers the full session, even when an individual agent is selected above. Pi 1.12 exposes no dedicated cost extension slot: the plugin attaches to the cost popover identified by its own composer’s `aria-controls`. If the hooks are absent, the native figures remain unchanged. This is a read-only view for session readers, not a second ledger. It needs no CLI calls and stores nothing. Identical ACP model keys are combined, even across different agents. Standalone ACP chats are separate.

Pi's original dollar figure still sums recorded costs. Its breakdown can omit zero-cost subagents. An adapter may report tokens without a USD amount, as observed with Antigravity and Codex. The ledger cannot distinguish missing prices from a genuine zero. The pane shows **Unknown** in either case. Positive amounts are reported amounts only, not an estimate or a subscription bill. A model with some unpriced turns can have a partial amount.

Token counts are the input, output, cache read and cache write fields as recorded. A zero counter can also mean the adapter omitted that field. The pane does not add counters together or call `usage_update.used` token spend: that is context occupancy. A missing breakdown is not proof of no activity.

## If a turn stops

After Pi sends a prompt, a broken connection does not tell us whether the agent already acted. The provider stops the turn instead of letting Pi automatically retry it. Check the file, service or other destination before asking again. A recorded interruption separates the next prompt from the failed one, including after a worker restart. This is not an exactly-once guarantee for a manual retry, a crash or an agent’s own retries. A refusal or a token or turn limit is not a successful answer.

## Good to know

- The agent works with its own tools and rules. Pi's tools, skills and instructions don't apply to it.
- On **This device**, new local providers default to **Allow everything (YOLO)**. This lets the agent edit files and run commands without asking. Remote folders never inherit this bypass. They use **Default** for Claude Code and Antigravity, **Read only** for Codex unless you select another supported native mode. A CLI can allow actions without asking in its own mode.
- A mode belongs to the agent and counts in every chat with it, from your next message on.
- Agents use the selected machine's programs, files and login. Choose a new chat if you switch machines or folders. The native launcher uses a POSIX shell and, for Claude Code and Codex, `npx` with pinned adapters and installation scripts disabled. Windows hosts are not supported by this launcher.
- What you send while an agent works reaches it when its turn is over.
- Old standalone chats are read-only. Their stored transcript remains available under **ACP Agent (old chats)**. No messages are replayed or imported into new subagents. Finish old work and save unsent drafts before updating.

## What survives a switch

Pi owns the transcript. Each agent has its own external session. In native chat, the plugin scopes new response IDs to the provider, Pi provider session, conversation, machine and working folder. A fork gets its own external session. When compaction hides the ID, the plugin reads Pi’s recorded entries back to the most recent matching response, stopping at a reset or an inherited entry. Older IDs can be migrated only from a local entry; those IDs did not record the folder.

The shared client tries `session/resume`, then `session/load` when supported. It ignores replayed events. If neither restores the session, native chat starts fresh with the available Pi context.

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
| `legacy/`                                                       | Read-only history and the released storage and session contracts                |

`npm test` includes the server tests with stand-in agents. They need no login. `npm run test:server` runs just the server suite. It checks the native provider with a synthetic side effect followed by a lost reply, and verifies read-only history.

## Delegated activity

Use Pi’s native Subagents for all delegation, including Claude Code, Codex and Antigravity. Choose the ACP provider and model available in the session, and keep the intended machine and folder. Send follow-ups to the same subagent. The standalone start, send, wait, answer and stop tools have been removed.

**Subagents** covers all native helpers. **ACP** filters the same conversations by their current model’s visible built-in or custom ACP provider, not their names. It is a subset, not an extra count. **Background tasks** still shows shell jobs. Each chip counts active work first, otherwise unarchived entries. Open an ACP row for the native conversation, approvals and Stop. Archiving or restoring from either list affects the same conversation. Only ACP rows are affected by Archive all in the ACP filter. A model change or loss of provider visibility can remove a row from the filter without removing its conversation.

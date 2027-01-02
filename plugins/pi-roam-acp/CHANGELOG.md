# Changelog

## [0.11.0]

- Follow the stable ACP Registry on demand instead of bundling release URLs and versions. Keep the last valid index offline and recheck the selected installation plan before starting it.
- Show installed agents without waiting for the network. Scan PATH directories once per listing and resolve only the chosen CLI again at creation. Distinguish new copies by number without renaming existing providers.

## [0.10.0]

- Replace command entry with a searchable, offline ACP Registry directory. Show installed agents first and offer owner-confirmed installation from pinned sources where available. Keep the three shortcuts, previous providers and their permission choices. New local providers default to YOLO.

## [0.9.0]

- Add owner-configured local stdio providers, legacy model and mode discovery, file and terminal callbacks, and YOLO by default for new local providers.

## [0.8.0]

- Delegate exclusively through native Subagents. ACP is a filtered view of the same conversations. Old standalone chats remain readable; their executor and tools are retired.

## [0.7.5]

- Follow ACP usage changes from the session worker instead of requesting a ledger snapshot from every open composer after every spend update.

## [0.7.4]

- Show ACP usage directly in the existing cost popover, prepared from native spend updates before opening. One scroll area, no second panel or extra click.

## [0.7.2]

- Read native ACP usage by model from the session ledger inside the native cost popover. Distinguish unknown prices from reported spend without estimating charges.

## [0.7.0]

- Discover ACP agents on the default machine and run them in the selected chat folder. Never apply a local blanket grant to a remote session.
- Preserve session isolation, report refused actions, ignore stale tool updates and keep workers alive during permission requests.

## [0.6.0]

- Require Pi Roam 1.12 and show the reasoning levels the agent offers instead of every level.
- Stop automatic retries when a dispatched ACP prompt loses its reply. Distinguish refusal, cancellation and limits from completed turns.
- Run native provider and delegation server checks in the default test suite.

## [0.5.4]

- Isolate ACP conversation branches and folder changes. Recover the last local ACP session from Pi history after compaction, without inheriting a parent’s session.
- Share the ACP handshake, resume/load fallback and server subprocess cleanup across both entry points. Ignore replayed events. Report failed restoration on standalone sessions.
- Acknowledge prompts on completion instead of enqueue. Preserve streamed replies, reject unsupported new images explicitly and report tool status at handoff without sending raw tool output.

## [0.5.3]

- Use the calling session’s matching ACP permission mode for delegated messages. Prefer one-time grants in Allow everything mode.

## [0.5.2]

- Drain queued ACP results without starting an extra turn, and require the local device for provider launches.

## [0.5.1]

- Show the activity chip only once, even with subagent tabs open.

## [0.5.0]

- Track ACP sessions started in this chat, open them for permission requests, stop work, and archive or restore finished conversations.

## [0.4.4]

- A permission prompt, a step or a history too long to show whole says so, and how much is missing. It was cut without a word.

## [0.4.3]

- Adding an agent no longer empties the page (React error 185).

## [0.4.2]

- Stopping an agent while it starts really stops it.
- Adding an agent that doesn't answer gives up after 30 seconds.
- What an agent cost isn't counted twice after it reconnects.
- An answer to a permission that fails says why.
- An update keeps the agents of a running Pi.

## [0.4.1]

- The mode stands after the model and the thinking level, in their look.

## [0.4.0]

- Agents allow everything (YOLO) by default. A mode you chose before stays.
- A dropdown for the mode, beside the model in a chat and on the start screen.

## [0.3.3]

- Named for what it is: ACP agents.

## [0.3.2]

- Agents are added from the start screen; the New menu no longer lists them.

## [0.3.1]

- A new chat shows which agents are added. Press one to pick its model, or to add it.
- Adding an agent says what it does, marks the ones added already, and shows what to do next.

## [0.3.0]

- Claude Code, Codex and Antigravity are models in Pi's own chat: pick one in the model picker, also in the middle of a chat.
- Their steps show as Pi's, and what they ask shows in the chat and the Inbox.

## [0.2.0]

- A session looks and works like a Pi session: messages with their time and sender, steps on one line that opens, copy and quote below an answer.
- Shows how full the context is, the cache hit rate and the cost below the message field, where the agent reports them.

## [0.1.0]

- Sessions of Claude Code, Codex and Antigravity, and tools for Pi to hand them work.

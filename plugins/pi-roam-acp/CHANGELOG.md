# Changelog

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

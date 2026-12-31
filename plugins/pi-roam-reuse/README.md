# Subagent Reuse

Before starting another helper, ask the main agent to find someone who has worked on the same topic in this session. This includes archived helpers and native ACP subagents. No separate roster, model call, embedding service or background job.

```ts
return await tools.geminixiang__reuse__tools__find({ query: "WebSocket Chord reconnect" });
```

Use short keywords separated by spaces, not a full prompt. English terms match whole words, Chinese terms also match inside a phrase. `requiredTools` optionally checks exact Pi tool or namespace names from the native list. `limit` defaults to 5 (1–50). `omitted`, `unavailable` and `incompatible` distinguish extra matches, missing conversations and excluded tool sets.

`find` calls native Subagents list and reads the helpers’ own saved entries on demand on the worker. It skips inherited history, tool output, attachments and thinking blocks. It matches assignments sent by the main conversation and final assistant text. It returns matching query terms and counts, not excerpts. `lastMatch` is the newest matching entry ID. A match is evidence of prior discussion, not proof of completion or of current permissions.

Check the candidate’s current name, ID, model, machine, folder, state and tools before using native `pi__subagents__tools__send`. A send can restore an archived conversation or steer busy work. Do not send to ambiguous names. No messages are sent automatically and native spawn is not intercepted. Use fresh agents for coverage gaps, required isolation or independent review.

Requires Pi Roam 1.12+, native Subagents and Code Mode. The tool is main-only. Disable Subagent Reuse under Agent tools to opt out. No web panel or transcript copy is created.

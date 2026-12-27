# Changelog

## [0.4.0]

- Wait for a GitHub pull request with `start({pullRequest})`. It listens to GitHub Event Streams instead of polling, and wakes the conversation when pending checks finish or someone reviews, comments, merges or closes.

## [0.3.2]

- Replay kept output before stopping or timing out, and check the person’s own access for panel controls.

## [0.3.1]

- Show the activity chip only once, even with subagent tabs open.

## [0.3.0]

- Use the same activity controls as ACP and filter long lists by name.

## [0.2.2]

- Match Subagents archive actions and hide the chip when all tasks are archived.

## [0.2.1]

- Keep the native Subagents popover at full width when both chips are visible.

## [0.2.0]

- Open the session’s background tasks above the composer. Inspect output, stop a job, archive finished tasks and restore them.

## [0.1.0]

- Start, list, read and stop background Bash tasks, with completion notifications in the originating conversation.

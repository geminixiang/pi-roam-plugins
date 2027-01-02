# GitHub Preview

As the Pi owner, click a github.com issue or pull request link in chat. Escape or Close returns to the conversation. Ctrl/Cmd-click or **Open on GitHub** keeps the original site available. Links to files, checks and other subpages still open normally.

Assignees and pending PR reviewers (people and teams) appear on the right, or above the description on narrow screens. Read the description and replies in chronological order. Jump to the latest comment from the header or follow a direct comment link to its highlighted entry.

Chat doesn’t subscribe to GitHub quick view until you open the sheet. On a cache miss it asks the server's signed-in `gh` for the description, comments, PR reviews and inline discussion. The panel doesn't require mgrd or a model, write to GitHub, add a chat message or persist the result. Successful quick views stay in server memory for up to five minutes (32 entries, keyed by owner and thread). The time beside **Refresh** is the fetch time. Refresh bypasses the cache. Images are links. It is a reading view, not a synchronized snapshot, diff viewer or CI check.

## Upgrading from Inbox

Version 0.7.0 retires the sidebar, notes, event collection and automatic briefings. Opening a GitHub discussion is now the only way this plugin reads GitHub. Nothing polls mgrd, submits prompts or retries old work. The plugin keeps its original package and plugin identifiers for in-place upgrades. It does not erase old events, briefs, reader sessions or external mgrd subscriptions. If a separate GitHub bridge is running, it continues collecting independently; this plugin does not forward those events to agents.

## Check a thread without a model

From the repository root, run `node scripts/inbox-context.ts 'https://github.com/earendil-works/pi/issues/13531' --full` with Node 26 and an authenticated `gh`. Omit `--full` for metadata and selected timeline events only. The script reads GitHub without posting, saving a report or sending data to a model. Output may contain private or untrusted text.

Both the script and the Inbox reader check issue metadata before and after reading. It retries once on a changed timestamp, state or mismatched comment count. This is not an atomic snapshot. Linked threads, CI runs and deployment state are not fetched automatically.

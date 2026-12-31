# Inbox

What happens outside Pi Roam, in one list: GitHub, mail, chats, workers and your own notes.

## GitHub quick view

As a Pi owner, click a github.com issue or pull request link in chat or Inbox. Or paste a link into Inbox search and press **Read here**. Escape or Close returns to the previous view. Ctrl/Cmd-click or **Open on GitHub** keeps the original site available. Links to files, checks and other subpages still open normally.

Assignees and pending PR reviewers (people and teams) appear on the right, or above the description on narrow screens. Read the description and replies in chronological order. Jump to the latest comment from the header or follow a direct comment link to its highlighted entry.

Chat and Inbox don’t subscribe to GitHub quick view until you open the sheet. On a cache miss it asks the server's signed-in `gh` for the description, comments, PR reviews and inline discussion. The panel doesn't require mgrd or a model, write to GitHub, add a chat message or persist the result. Successful quick views stay in server memory for up to five minutes (32 entries, keyed by owner and thread). The time beside **Refresh** is the fetch time. Refresh bypasses the cache. Images are links. It is a reading view, not a synchronized snapshot, diff viewer or CI check. The separate automatic briefing feature below has its own data policy.

## Needs mgrd

The plugin doesn't collect anything itself yet. It reads from [mgrd](https://github.com/geminixiang/pi-stuff/tree/main/packages/mgrd), a small service that has to run on the same macOS or Linux machine. Without it the list stays empty and you can't add notes. To receive GitHub notifications, sign in with `gh auth login`, then run `mgrd service enable github-bridge`.

## Read-only trial

Opening Inbox loads one digest, without a duplicate list of briefs. The legacy list remains available to older clients. Choose a model at the top to start. Needs you opens first. Needs verification, Follow-up and No action now stay folded until you expand them or search. No action now does not mean verified completion. These are suggestions; there is no automatic investigation or external write. Select no model to pause future requests. Existing briefs and conversations remain.

- The first read sends the thread to your chosen provider. Later notifications still trigger full GitHub reads. Unchanged data skips the model. New discussion is appended to that thread’s native conversation. Edits or deletions force a new full read. A changed model, account or prompt starts a separate context.
- After a response reaches 16,000 reported tokens (input including cache, plus output), the next update starts a new conversation from structured notes. This is a rotation threshold, not a hard context limit. Summaries must have the requested shape. The previous snapshot stays on disk if validation fails. Commitments with quotes matched to the source are retained separately from the model’s working context. They are reminders, not proof. The reader does not independently verify delivery of each promise or schedule follow-ups yet.
- It has no tools, and each thread is a conversation of its own in the session **Inbox reader**. The plugin refuses to ask when it finds a tool there. So a comment can mislead the answer, but can't make anything run.
- It checks the latest 1,000 events for new work. There is no scheduled recheck yet. Fingerprints and the brief are saved together. Reader conversations can contain the source text.
- It can be wrong, mostly about who is waited for. The title opens the thread.
- Threads are read with the `gh` command, as the account signed in there.

## Good to know

- Events are [CloudEvents 1.0](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md), collected by [mgrd](https://github.com/geminixiang/pi-stuff/tree/main/packages/mgrd). A new source is a new mgrd bridge, not a change here.
- Every event is kept as it came. `events/summary.ts` alone decides how one reads in the list, so a new way of sorting them applies to old events too.
- Each Pi has its own mgrd subscription, `pi-roam-<hash of its data folder>`, which takes everything. Two readers of one subscription take events from each other, so two Pis never share one.
- An event is stored before it is acknowledged, so a crash repeats one and never loses one.
- An event is information, never permission to act.

A subscription starts at the moment it is made: older events stay in mgrd.

## Check a thread without a model

From the repository root, run `node scripts/inbox-context.ts 'https://github.com/earendil-works/pi/issues/13531' --full` with Node 26 and an authenticated `gh`. Omit `--full` for metadata and selected timeline events only. The script reads GitHub without posting, saving a report or sending data to a model. Output may contain private or untrusted text.

Both the script and the Inbox reader check issue metadata before and after reading. They retry once on a changed timestamp, state or mismatched comment count. This is not an atomic snapshot. Linked threads, CI runs and deployment state are not fetched automatically.

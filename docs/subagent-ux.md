# Session activity: follow Subagents

For work that continues while the person chats, start with the native Subagents experience. Compare behavior on the installed Pi before designing a new control. These are reference behaviors, not guarantees that every extension already implements them.

## What to match

- **At rest:** no chip without unarchived work. One item can use its name. While working, count running items; otherwise count unarchived items. Surface failures even while other work runs. Avoid flicker between consecutive runs.
- **Open:** anchor to the full composer row, not the trigger. Keep the field visible. Let a long list scroll inside the available height. Escape, outside click and Back dismiss it. Restore focus unless navigation deliberately moved it.
- **Scan:** put failures first, then running work, then completed work. Hide a lone group heading unless it carries an action. Show elapsed time while working and relative time at rest. The native list offers a name filter above eight rows. Keep it visible while filtering.
- **Act:** the row opens the useful detail. An independent archive or restore button has a named icon and a tooltip. On desktop it replaces the time on hover or keyboard focus; on touch it stays available without hover. Stop cancels work; archive changes visibility. Never conflate them.
- **Archive:** offer Archive all only for at least two completed items and an empty filter. Exclude running and failed work. Prevent duplicate actions while pending. Keep focus in the list when a row disappears. Archived starts collapsed, including when empty. Restore puts a row back. Archiving the last visible item removes the chip and popup. A new item brings the chip back.
- **Cost:** opening a list should not wake an agent. Subscribe to summaries, not full logs. Run timers only while needed. Keep task-specific actions and details local to their plugin.

## Before calling it done

On a temporary Pi, create real Subagents and plugin activities in the same session. Test neither, each alone, both together, then archive the last item in each order. Open both popovers separately before and after. Compare their widths against the native baseline. The native bar is a sizing anchor: shrinking it to the trigger once collapsed its list to 111px. Do not override native layout to fit another chip.

Exercise a failed item, a long name, more than eight rows, filtering, single and bulk archive, restore, reopening and a new item after all were archived. Check keyboard, pointer and phone-width touch interactions. Report deviations and untested cases. Do not edit the built-in plugin.

## Primary references

Relative to the installed `@earendil-works/pi-roam` package, compare `plugins/subagents/subagents-bar.tsx` (summary, focus and anchor), `plugins/subagents/agent-list.tsx` (grouping, filtering and actions), `plugins/subagents/subagents.module.css` (pointer and touch), `plugins/subagents/elapsed.tsx` (clock) and `plugins/coding/session-frame.tsx` (dock). Prefer public Pi Roam and Elanor primitives. Treat DOM placement as version-specific and keep a fallback.

## ACP is a filter

Open the same native conversation from both lists. Confirm the ACP chip counts only children whose current provider is a visible ACP agent, even after renaming or switching models. Archive in one list and restore in the other. Confirm a non-ACP child survives bulk archive in ACP. Use the native composer for Stop. Standalone history is not a source of tasks.

## Shared implementation

Edit `shared/activity/`, then run `node scripts/sync-activity.ts`. Each independently loaded plugin bundles its own copy; `npm run check` rejects drift. Keep the plugin-specific mapping, permissions and data access outside the shared view. In the mobile test show ACP, Background Tasks and Subagents together.

Open a native subagent in a side tab and switch to a second one before closing both. Each tab mounts its own composer. Assert that each session chip occurs exactly once throughout, and that the subagent pane has none. Scope the chip to the main conversation before subscribing to its task data.

# Inbox

What happens outside Pi Roam, in one list: GitHub, mail, chats, workers and your own notes.

## Needs mgrd

The plugin doesn't collect anything itself yet. It reads from [mgrd](https://github.com/geminixiang/pi-stuff/tree/main/packages/mgrd), a small service that has to run on the same macOS or Linux machine. Without it the list stays empty and you can't add notes. To receive GitHub notifications, sign in with `gh auth login`, then run `mgrd service enable github-bridge`.

## Good to know

- Events are [CloudEvents 1.0](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md), collected by [mgrd](https://github.com/geminixiang/pi-stuff/tree/main/packages/mgrd). A new source is a new mgrd bridge, not a change here.
- Every event is kept as it came. `events/summary.ts` alone decides how one reads in the list, so a new way of sorting them applies to old events too.
- Each Pi has its own mgrd subscription, `pi-roam-<hash of its data folder>`, which takes everything. Two readers of one subscription take events from each other, so two Pis never share one.
- An event is stored before it is acknowledged, so a crash repeats one and never loses one.
- An event is information, never permission to act.

A subscription starts at the moment it is made: older events stay in mgrd.

# Matrix Reader

## [0.9.1]

- Allow explicit per-session approval of the dedicated GitHub notification room in an owner-only main conversation even with Private off. Apply the same scope to delivery, wake, read and acknowledgement, independently of Slack trust. Other manual rooms still require Private.

## [0.9.0]

- Add an opt-in GitHub source alongside Slack. Forward new participating notifications through a dedicated local Matrix room, with existing room grants, filters and agent delivery. Open the flow diagram after sign-in.

## [0.8.0]

- Separate Slack authentication and portal checks from Matrix room handling. Guide first connections and manage workspace trust in Pi.

## [0.7.2]

- Open the selected session’s live subscription rules first, separate from optional manual room grants.

## [0.7.1]

- Open settings from the corresponding flow block instead of expanding separate rows below the diagram.

## [0.7.0]

- Show Slack, Matrix and subscribing sessions as a live owner-only flow diagram.

## [0.6.1]

- Allow the Matrix v1 thread endpoint through the local TLS reader.

## [0.6.0]

- Opt in to trusted Slack workspace subscriptions and thread reading for sessions with no other readers.

## [0.5.0]

- Ask for a Slack room by name in a private chat. Confirm the first subscription inline instead of managing invitations and access separately.

## [0.4.1]

- Show pending Slack Bridge invitations and let the owner accept individual rooms before granting agent access.

## [0.4.0]

Grant a private session access to a room from the owner panel. Subscribe by sender, mention or keyword, wake on matches or leave them pending, then review and acknowledge without posting to Matrix. Recover limited timelines and distinguish replies, threads, edits and redactions.

## [0.3.0]

Connect Slack through the local Bridge email flow, list logins and stop safely at unsupported browser challenges. Hide raw IDs on unnamed rooms.

## [0.2.3]

Restore owner login from Pi Secrets across sessions and restarts. Show Matrix retry delays and avoid repeat sign-ins.

## [0.2.2]

Open Matrix from the sidebar without leaving the current conversation. The owner can also use Global settings.

## [0.2.1]

Register reader tools in their Pi agent namespace.

## [0.2.0]

Add owner-only local Matrix registration, sign-in, room reading and logout in Global settings.

## [0.1.2]

Support local Matrix TLS without changing system trust. Verify account and allowed room membership without reading messages.

## [0.1.1]

Accept room version 12 IDs without a homeserver suffix.

## [0.1.0]

Read allowed rooms and poll for new events. Includes a foreground mention monitor.

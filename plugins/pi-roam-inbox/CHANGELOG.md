# Changelog

## [0.7.0]

- Retire Inbox. Remove the sidebar, mgrd consumer, scheduled reader and worker. Keep the owner-only GitHub quick view in chat and the standalone context script. No migration or deletion of existing records.

## [0.6.4]

- Send the digest without a second copy of its briefs. Older clients can still read the legacy list.
- Request GitHub preview access only when an owner opens the sheet, not on every page load.

## [0.6.3]

- Keep successful GitHub previews for five minutes. Refresh still fetches immediately.

## [0.6.2]

- Read descriptions and replies in one GitHub-style timeline with a jump to the latest comment and a responsive people sidebar.

## [0.6.1]

- Show assignees and outstanding PR review requests, including teams, above the description. Cache successful reads for one minute with a manual refresh.

## [0.6.0]

- Open GitHub issues and pull requests in a read-only sheet from chat or Inbox. Owners can also paste a link in Inbox search. No model or browser session needed.

## [0.5.1]

- Keep the last successful brief during temporary failures and retry with a bounded delay.

## [0.5.0]

- Show personal actions first. Keep unverified work, follow-ups and quiet threads separate, searchable and read-only.

## [0.4.0]

- Continue a separate native Reader conversation for each GitHub thread, rotating it from structured notes and independently retained commitments.

## [0.3.0]

- Keep one verified baseline per thread and avoid repeating unchanged GitHub discussion in model requests.

- Check GitHub timeline events, pull requests behind issue links and changes during a read before briefing.

## [0.2.0]

- Sorts GitHub threads by whose turn it is, with the next step, once you pick a model. The model gets the whole thread and no tools.

## [0.1.1]

- Shows a long title whole.

## [0.1.0]

- Collects every event of the local mgrd and lists the newest ones.
- Adds a note of your own as an event.

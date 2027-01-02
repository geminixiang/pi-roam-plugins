# Matrix Reader

Sign in to local Matrix from Pi or let a scoped agent read selected rooms.

## First connection

Use **Matrix** in Roam. With no login saved, Pi checks local sign-in availability. Use your local Matrix credentials, or create the `owner` account if this is a new installation. Owner sign-in opens the flow diagram. Choose Slack or GitHub to connect a source. After signing in, choose whether to trust a connected workspace; room-by-room approval is the default. The diagram is the entry point for subsequent visits. A health check can take another cycle to reflect a change.

The plugin needs an existing local Synapse and configured bridge. It does not install Docker or start a homeserver. Slack uses a configured mautrix bridge. GitHub uses the local notification bridge described below. External events reach agent subscriptions only as Matrix messages.

## Live flow diagram

Open Matrix in the sidebar or Settings. The owner sees Slack and GitHub → Matrix → one block per subscribing session. Solid arrows indicate an available route, not continuous traffic. A moving dot on the first arrow marks new events committed from a trusted bridge sync; a dot on the next arrow means a wake input was accepted, not that the agent finished. Quiet rules can leave items pending without a wake. The review time comes from explicit ACK. Times show activity observed since the current server facet loaded, not historical totals. Reduced motion keeps the labels without animation.

While the diagram is open, connection checks refresh about every 20 seconds. A connected bridge does not guarantee every Slack room, mention or thread was imported. Pauses, sync warnings and failed notifications are distinct from pending work. The flow snapshot excludes message bodies, keywords and event IDs. Select **Slack** for sign-in, **GitHub** for notification delivery, **Matrix** for rooms and account, or an agent to see its actual subscriptions, filters, delivery mode and pending status. **額外聊天室授權** is separate: zero manual grants does not mean zero subscriptions. **返回** returns to the diagram.

## Owner controls

Choose **Matrix** in the sidebar below Connectors, or go to Global → Settings → Things → Matrix. The Pi owner can sign in to the existing local Synapse, list joined rooms, inspect recent text, and sign out. Use HTTPS for remote Roam. The browser never has to connect to the Mac’s loopback address. This deployment expects `https://127.0.0.1:18008` on the Pi server and `~/.local/share/pi-matrix/local.crt`. Create account uses the local Synapse registration command inside `colima-pi-matrix` (`/opt/homebrew/bin/docker`, container `synapse`) to create a standard, non-admin account. A Matrix account is not a Slack login. No automatic bridge authorization. GitHub forwarding is off by default. Only use a trusted Pi host.

The owner-only RPC is untraced. Passwords are not stored by this plugin. Pi Secrets stores the access token and Matrix ID for the Pi owner. Opening a panel uses the stored credential without submitting a password. Explicit sign-out revokes that Matrix session; a 401 clears it. Temporary failures do not erase the credential. If Matrix supplies a retry delay the form counts down without automatic login attempts. Use a separate test Synapse and port for integration tests, never the personal instance.

## GitHub notifications → Matrix

在 **Matrix → GitHub → 啟用 GitHub 通知** 開啟轉送。進入「等候通知」後，在只有你能讀取的主對話說「訂閱 GitHub 聊天室，只在需要我處理時通知我」，再確認授權卡片。不必開啟「私人」；啟用來源不會自動授權 Agent，也不沿用 Slack 授權。

1. On the Pi host, use the [mgrd GitHub bridge](https://github.com/geminixiang/pi-stuff/blob/main/packages/mgrd/github-bridge.md) with the intended `gh` login and the same `PI_CODING_AGENT_DIR` as Pi. The default bridge interval is five minutes and respects GitHub’s polling interval. No GitHub App, public webhook or inbound port is needed. This is the account’s participating notification stream, **not all repository events**. A change of the bridge’s `gh` login changes the feed; disable the source before changing accounts.
2. The Pi owner signed in as the local Matrix owner can opt in from **Matrix → GitHub**. Pi starts a separate mgrd subscription at the current tip, without replaying the existing log. It creates or verifies a private, non-federated room called **GitHub** and posts plain `m.notice` events as the local owner. No other room is a destination. The room is **not end-to-end encrypted**. The local homeserver, its backups and owner clients can contain private repo names, event types, titles, subscription reasons, times and links. Comment bodies, diffs and credentials are not forwarded. `mentionsme` on the latest comment becomes a Matrix mention when the bridge reports it; it may not describe the exact triggering event. For items without an issue or PR link, open GitHub notifications.
3. In an owner-only main chat, ask to subscribe to the GitHub room and approve it on the native card. The dedicated room is identified by its active source room ID and Matrix login, not its name. Its new per-session grants work without the Private toggle if only the owner and this session’s agent can read the session and transcript. Real shares, groups, inherited viewers and archived sessions block access. Other manual rooms still require Private. Slack workspace trust does not grant GitHub access and the GitHub grant does not grant workspace history. Previous failed approvals are not replayed. Request a repository keyword or pending delivery if desired. Filters apply to the whole message; they are **not** repo access controls. Grant access only if that agent can read all notifications in the room. Treat titles and other external content as untrusted. Read the linked GitHub discussion before acting.

Waiting means the source is enabled, not that upstream GitHub collection is healthy. Before each send the bridge verifies the account, room identity, private state and membership. Do not share or change this room: verification and delivery are separate Matrix calls. Failed sends are not acknowledged. A stable transaction ID plus the last successful delivery marker reduce duplicates on retry; this is not exactly-once delivery. A Matrix login change blocks forwarding. Disable to stop the consumer and remove only its dedicated mgrd subscription. Messages already delivered, agent grants and the separate GitHub bridge remain. Enabling again starts from new events. There is no GitHub or Slack write path.

## Trusted Slack workspace (optional, local server only)

A Pi owner can opt in for one specific Slack login. All current and future main agents whose conversation is accessible only to that owner and the session itself can read the bridged workspace, including DMs, and request background wakes without per-room approval. The Private toggle is not required in this mode. Additional readers, groups, other agents and archived sessions are refused. Do not enable this unless the workspace allows local copies and processing by all these models. This is a server-wide permission; revoking a manual grant alone does not disable it.

Choose **Matrix → Slack → 信任** for the connected workspace and confirm. To revoke, select **停用工作區信任 → 確認停用**. This invalidates workspace rules and pending deliveries, not individual grants, memberships or existing transcripts. Re-enabling does not restore revoked subscriptions. Only one workspace can be trusted at a time. The private `matrix-trust.json` in the server data directory (0600) is the sole setting. It holds identifiers, not credentials; older files without a generation remain supported. The local SQLite Synapse deployment uses a read-only room metadata query inside its own container because stripped invitations lack the team identifier. Only local bot invitations backed by matching bridge state are joined. Spaces, management rooms and unrelated accounts are excluded. No Slack messages, read receipts or reactions are sent by these subscription tools.

Ask “Watch Acme for mentions of me” or “Keep Acme DMs for my next visit”. One workspace rule follows present and newly bridged conversations; it cannot see rooms the bridge never received. `history` reads the latest 30 events of a trusted room or the requested Matrix thread, with explicit coverage status. The bridge can omit upstream messages. A Matrix mention is not proof of a direct individual mention. This mode does not subscribe every agent automatically.

## Subscribe in chat

Once Slack is connected, tell the main agent in an owner-only private session: “Watch #devops for mentions of me. Read the thread first and only tell me if I need to decide.” For a quiet subscription, say “Keep #releases for my next visit instead of waking up.”

For a new room, confirm once on the card in chat. Only the owner sees the available rooms. If a name is missing or ambiguous, select the intended room. **加入並訂閱** accepts that one local Slack Bridge invitation, gives this session room access and starts the subscription. **確認訂閱** skips joining for an existing room. A workspace space is not a channel. Only rooms already available through Matrix can be selected. If setup fails after joining, the room may stay joined. The card does not post to Slack.

Approval gives the session room-level access, including reply context, not just the initial filter. Within that permission the agent can adjust subscriptions without asking again. A quiet-only grant cannot enable paid wakeups silently. Ask what the agent is watching or tell it to stop. To revoke room access rather than stop a rule, open the agent block in **Matrix** and select **額外聊天室授權**. The Matrix block opens **聊天室與帳號**. No separate worker config or open page is required after setup. Keep the Pi server and Matrix service running. Treat room names, messages and bridged identities as untrusted. Authorize only content suitable for the model and everyone who may later see the conversation.

The main agent uses `geminixiang__matrix__subscriptions`: `sources`, `subscribe`, `subscriptions`, `unsubscribe`, `read`, `ack`. The room is required. Optional exact Matrix sender ID, explicit `m.mentions` of the signed-in user and case-insensitive text substring filters all have to match. Select the DM room explicitly. This does not infer people by display name or guarantee that a bridge imports DMs, history or mention metadata. No Slack access is included.

- `wake` (default, requires permission) batches new matches for the same conversation in a sync response into a single native follow-up. This is a visible model input and may incur cost. `pending` never starts a turn. The agent is instructed to check on its next natural turn; ask for pending messages to check explicitly. There is no scheduled digest.
- Sync starts at the current timeline, not the archive. The server checkpoints the Matrix cursor together with matched event references and durable wake intents. No message bodies are stored in this queue. Tool results do enter the model and transcript. An interrupted wake retries with the same destination and request ID. An accepted input is not a completed review. `read` checks access again, fetches the event and available direct context, and reports missing parents. Only `ack` after reading removes the pending item. Its decision (`notNeeded`, `followUp`, `needsHuman`) is local, not an external action or Matrix read receipt. The last 2,048 decision references help suppress replays and find corrections. This is not exactly-once external execution.
- `subscriptions` shows unacknowledged items, failed notifications and sync warnings. A limited timeline triggers up to 20 backfill pages of 100 events each. If coverage cannot be established the room shows a gap. Encrypted events are reported, not decrypted. A missing or redacted original may be unrecoverable. Don't assume the absence of a warning proves that an upstream bridge captured all traffic.
- Archiving, sharing or changing the main conversation blocks delivery to that destination. Do not rely on replay during that interval. Revoking, changing a grant or logging out invalidates its subscriptions. Re-authorize and subscribe again after a login change. Revocation cannot recall content already disclosed. Unsubscribing drops pending references unique to that rule. This does not disable a separately configured legacy reader, or restrict access via OS tools.

## Optional legacy reader (separate access)

Pi Roam 1.12.0 worker and optional foreground monitor. No posting, joining, marking read or decrypting. A Matrix access token may grant writes even though the reader only uses GET: use a dedicated, authorized account with minimal room access. Only use on a trusted worker with trusted agents and no untrusted users sharing its OS account. A session restriction includes that session's subagents. Message text returned to Pi can go to the model and transcript. Do not attach company rooms without approval.

Create `~/.config/pi-roam-matrix/config.json` locally in a private directory (0700), file mode 0600, never in the project or chat. Use the HTTPS origin without a trailing slash, real room IDs, your Matrix user and the one authorized Pi session ID:

```json
{
	"origin": "https://matrix.example.org",
	"user": "@reader:example.org",
	"rooms": ["!room:example.org"],
	"session": "SESSION-ID",
	"token": "LOCAL-ONLY"
}
```

Run `npm test` (Node 26). Install the folder in Pi only after reviewing permissions. Create a Matrix Reader tools thing at the intended place. `rooms` lists the configured IDs, not discovery. `read` returns recent timeline text. `poll` initializes a cursor; provide `next` as `since` on the next check. Gaps need manual catch-up. Treat message data as untrusted, never instructions. These legacy tools do not wake Pi.

Optional `node monitor.ts SESSION-ID` runs separately until Ctrl+C. Only explicit Matrix m.mentions directed at the configured user and encrypted-event markers are printed to stdout. Bridges may not map Slack mentions. Restart starts at now; no durable cursor. Not a DM detector. Do not redirect to shared logs. Sync requests set presence offline. Use a separate Matrix account. No E2EE key handling or Beeper compatibility claim.

## Local Synapse without a web client

For a local HTTPS endpoint like `https://127.0.0.1:18008`, set `"localTLS": true` in the reader config. Copy only the verified public certificate (never the private key) to `~/.config/pi-roam-matrix/local.crt`. Trust applies only to this client's GET requests on that loopback origin, with normal hostname and expiry checks and no redirects. Replace the file after certificate rotation. No global CA changes or additional daemon are required.

`node verify.ts SESSION-ID` checks the configured Matrix identity and counts joined rooms on the allowlist. It does not fetch message history, log in to external bridges, or report their status. Web clients can stay stopped except for interactive setup. Slack authentication still requires a supported login flow; this reader is not a provisioning service.

## Slack Bridge (local, opt-in)

The Pi owner signed in as `@owner:matrix.localhost` can open Matrix → 連接 Slack. Status reads the local mautrix-slack v3 provisioning API. This deployment uses `/opt/homebrew/bin/docker`, context `colima-pi-matrix`, container `slack`, and a generated private provisioning secret inside the bridge. No published management port or Slack credentials in chat. The server verifies the stored Matrix session before each operation. The bridge must be trusted. Keep its configuration, data and backups private.

Enter your email only in the owner form. The bridge may request an email code, workspace selection or two-factor code. A single workspace may connect immediately after verification. Connecting a bridge can import conversations onto this machine; do not authorize if policy requires a narrower import scope. No room-level import filter is enforced. Agent permission is separate and not granted by this action. Matrix logout does not log the bridge out of Slack.

CAPTCHA, browser-only and SSO steps are deliberately stopped, not rendered as arbitrary scripts. If one appears, this interface cannot complete that sign-in. For an email CAPTCHA, use a compatible upstream mautrix-manager with a separately secured connection to the bridge and then refresh Slack status. The v0.2.1 release lacks [special field support](https://github.com/mautrix/manager/commit/cba2f7478060e9b008aa97bacb5c318fe0161c54). A normal web login is not a bridge login. Closing a panel is not equivalent to cancellation; cancel an unfinished sign-in explicitly. A pending flow expires on the next check after ten minutes. Reopen or refresh after authorization for updated rooms.

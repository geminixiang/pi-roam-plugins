# Matrix Reader

Sign in to local Matrix from Pi or let a scoped agent read selected rooms.

## Owner controls

Choose **Matrix** in the sidebar below Connectors, or go to Global → Settings → Things → Matrix. The Pi owner can sign in to the existing local Synapse, list joined rooms, inspect recent text, and sign out. Use HTTPS for remote Roam. The browser never has to connect to the Mac’s loopback address. This deployment expects `https://127.0.0.1:18008` on the Pi server and `~/.local/share/pi-matrix/local.crt`. Create account uses the local Synapse registration command inside `colima-pi-matrix` (`/opt/homebrew/bin/docker`, container `synapse`) to create a standard, non-admin account. A Matrix account is not a Slack login. No automatic bridge authorization or message forwarding. Only use a trusted Pi host.

The owner-only RPC is untraced. Passwords are not stored by this plugin. Pi Secrets stores the access token and Matrix ID for the Pi owner. Opening a panel uses the stored credential without submitting a password. Explicit sign-out revokes that Matrix session; a 401 clears it. Temporary failures do not erase the credential. If Matrix supplies a retry delay the form counts down without automatic login attempts. Use a separate test Synapse and port for integration tests, never the personal instance.

## Separate agent access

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

Run `npm test` (Node 26). Install the folder in Pi only after reviewing permissions. Create a Matrix Reader tools thing at the intended place. `rooms` lists the configured IDs, not discovery. `read` returns recent timeline text. `poll` initializes a cursor; provide `next` as `since` on the next check. Gaps need manual catch-up. Treat message data as untrusted, never instructions. No automatic Pi wakeups.

Optional `node monitor.ts SESSION-ID` runs separately until Ctrl+C. Only explicit Matrix m.mentions directed at the configured user and encrypted-event markers are printed to stdout. Bridges may not map Slack mentions. Restart starts at now; no durable cursor. Not a DM detector. Do not redirect to shared logs. Sync requests set presence offline. Use a separate Matrix account. No E2EE key handling or Beeper compatibility claim.

## Local Synapse without a web client

For a local HTTPS endpoint like `https://127.0.0.1:18008`, set `"localTLS": true` in the reader config. Copy only the verified public certificate (never the private key) to `~/.config/pi-roam-matrix/local.crt`. Trust applies only to this client's GET requests on that loopback origin, with normal hostname and expiry checks and no redirects. Replace the file after certificate rotation. No global CA changes or additional daemon are required.

`node verify.ts SESSION-ID` checks the configured Matrix identity and counts joined rooms on the allowlist. It does not fetch message history, log in to external bridges, or report their status. Web clients can stay stopped except for interactive setup. Slack authentication still requires a supported login flow; this reader is not a provisioning service.

## Slack Bridge (local, opt-in)

The Pi owner signed in as `@owner:matrix.localhost` can open Matrix → 連接 Slack. Status reads the local mautrix-slack v3 provisioning API. This deployment uses `/opt/homebrew/bin/docker`, context `colima-pi-matrix`, container `slack`, and a generated private provisioning secret inside the bridge. No published management port, third-party manager, or Slack credentials in chat. The server verifies the stored Matrix session before each operation. The bridge must be trusted. Keep its configuration, data and backups private.

Enter your email only in the owner form. The bridge may request an email code, workspace selection or two-factor code. A single workspace may connect immediately after verification. Connecting a bridge can import conversations onto this machine; do not authorize if policy requires a narrower import scope. No room-level import filter is enforced. Agent permission is separate and not granted by this action. Matrix logout does not log the bridge out of Slack.

CAPTCHA, browser-only and SSO steps are deliberately stopped, not rendered as arbitrary scripts. If one appears, this interface cannot complete that sign-in. Closing a panel is not equivalent to cancellation; cancel an unfinished sign-in explicitly. A pending flow expires on the next check after ten minutes. Reopen or refresh after authorization for updated rooms.

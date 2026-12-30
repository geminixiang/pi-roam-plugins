# Matrix Reader

Pi Roam 1.12.0 worker and a separate optional foreground monitor. No server, bridge or account is provisioned. No posting, joining, marking read or decrypting. A Matrix access token may grant writes even though this code only uses GET: use a dedicated, authorized account with minimal room access. Only use on a trusted worker with trusted agents and no untrusted users sharing its OS account. A session restriction includes that session's subagents. Message text returned to Pi can go to the model and transcript. Do not attach company rooms without approval.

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

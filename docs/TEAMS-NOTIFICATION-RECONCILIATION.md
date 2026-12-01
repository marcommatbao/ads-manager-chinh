# Teams notification dedupe and human reconciliation

## Setup (main/operator action after rollout)

1. Verify all replicas sending these notifications share the **same persistent `data/` volume**. Retain existing leads/orders sent history and backlog/checkpoint files. Do not reset them. This patch does not migrate or clear legacy history.
2. Back up that volume and verify it has never had this claim ledger provisioned. If both the ledger and marker have been lost, restore them; the application cannot distinguish complete volume loss from first use.
3. Sign in as `super_admin` with password change completed. Open **Settings → Jobs → Teams notification reconciliation**. Other roles cannot read or mutate this ledger. Cron/API keys/MCP do not authorize this endpoint.
4. Only for verified first use, check the persistent-volume confirmation and click **Provision ledger — no messages sent**. No outbound calls, legacy file changes, backlog sweep, release or resend occurs during provisioning. Ordinary future cron runs follow existing lookbacks/backlog policies; provisioning does not pause or trigger them.
5. Refresh and verify `Ledger ready`, original state totals and latest human outcome totals. Counts cover the whole ledger; the list is paginated in batches of 100 records (newest first). Existing successful legacy entries remain consulted before a send claim.

Files: `data/teams-notification-claims.sqlite` and immutable-by-application `data/teams-notification-claims.sqlite.provisioned`. Marker reservation is exclusive and fsynced (including parent directory) before ledger creation. SQLite schema/identity is committed with FULL synchronous writes and the directory is fsynced again. Only one concurrent initializer wins. Both marker and ledger must match version 2 and installation UUID; unexpected schema, corruption and unwritable storage block sends. The constructor never provisions.

An interrupted setup, malformed marker, unmarked existing ledger (including the earlier draft v1 store), or loss of a provisioned ledger blocks setup and sends. **Do not delete the marker to retry.** Main/operator must inspect and restore a verified matching backup, or design a separately reviewed recovery/migration. This patch deliberately provides no reset/recreate endpoint. Runtime status is advisory and is revalidated for each send.

## Human reconciliation

The current signed-in Super Admin checks the actual Teams channel/workflow/provider evidence, chooses delivered or not delivered, selects a reason, and enters a ticket/artifact identifier (3–120 ASCII characters; no URL, control characters, credentials or personal data). Only controlled reason codes and artifact references are accepted; an operator must still avoid sensitive material in identifiers.

The server records session actor ID, time, conclusion, reason and evidence in append-only SQLite audit rows with update/delete rejection triggers. Each POST compares ledger UUID, expected claim state and audit revision inside an immediate transaction. Stale pages must refresh. Corrections append another revision; they never rewrite audit. The list omits session identity and displays hashed event IDs, numeric Odoo record IDs (for matching channel/workflow evidence), event type, timestamps, states and sanitized audit references. Actor ID remains in the server-side audit. This is application-level immutability, not protection against an operator with filesystem/DB write access.

- `claimed`: sending was reserved before HTTP. A timeout, rejection, crash or failed acceptance write leaves an unknown outcome. No expiry or automatic retry exists.
- `accepted`: the HTTP endpoint accepted the request; this **does not prove Teams posted a card**. Subsequent duplicate attempts skip normally and backfill legacy notified history if its prior write failed.
- Human confirmed delivered: suppress sending and allow legacy history backfill.
- Human confirmed not delivered: retain the claim as a blocker; never mark an unsent event notified and never release/replay/resend it.
- No human conclusion: unknown remains unknown. Original state totals remain separate from human conclusions, so an accepted row with a not-delivered conclusion remains visible in both appropriate totals.

## Identity and limits

Dedupe keys bind canonical configured Odoo URL (origin plus installation path), database, numeric record ID and logical event; no Odoo username, password, webhook, customer name or phone enters keys. Login/webhook rotations do not replay. Draft and paid share one primary signal; cancellation is independent. The existing six-hour Lead customer suppression is preserved unchanged, alongside the new event-ID claim; it is not expanded into a new name-only policy. Existing order→lead cross-signal policy remains.

Changing the Odoo URL/path or database changes logical installation identity; review aliases, restore scenarios and migrations before such configuration changes. No new business environment variable is introduced. The earlier unshipped username-bound v1 ledger is rejected rather than silently adopted. Retained legacy history is not imported into permanent claims: historical entries that age out of legacy retention can become eligible if they later re-enter a notification query; this patch preserves current lookbacks/policies.

A separate app or deployment using another volume has independent claims and can send the same event. All senders must share the canonical volume; SQLite needs a filesystem with reliable locking/fsync. No application can detect loss of both ledger and marker without external inventory/backups. Teams/Power Automate can duplicate cards downstream even for one HTTP request; this local ledger cannot provide provider-side exactly-once delivery. During a send, another worker may surface a temporary uncertain blocker until acceptance is durable. No automatic recovery of abandoned claims is attempted.

## Verification boundary

Only temporary fixtures and mocked outbound calls are used in focused tests. A production build and browser fixture use synthetic users/keys and a separate temporary data directory; no real settings, Teams webhook or provider account is copied into that runtime. Main confirms test runtime cleanup. No live settings/data access, actual Teams messages, provider mutations or cron configuration changes are part of verification. S1 Google budget undo readback is an independent source change, not authorization to repeat the live pilot.

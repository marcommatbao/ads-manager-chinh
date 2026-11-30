# R3 — local implementation and acceptance status

R3 is **not accepted complete**. This worker changed local source only. No test, build, typecheck, provider call, notification send, commit, push, deployment or server startup was performed on this continuation. Main reported 17 prior jobs-delivery/report-observation/report-monitoring-settings tests passed before these changes; that result does not validate this patch.

## Admin configuration

`/settings/notifications` now includes a separate monitoring panel backed by GET/PUT `/api/settings/notifications`. Both methods require authenticated Super Admin. Settings live in `data/report-monitoring.sqlite` using SQLite immediate transactions, FULL synchronous writes and optimistic version checks across processes. There are no new R3 runtime environment knobs. Both monitoring and new durable outbound default false; this does not disable existing legacy sends. Configuration errors fail closed. Strict bounded stored JSON validation occurs before writes; corruption is preserved for operator repair, never reset. Initialization failures close the connection. PUT rejects unknown fields; actor ID and timestamp on changes are server-derived. Password-change sessions are denied.

The panel preserves existing Telegram/Email/Slack controls and does not modify Teams settings behavior. Those older controls still have their pre-existing simulated save behavior; the new monitoring panel has its own real save action.

Credentials remain in the existing encrypted `data/teams-webhooks-settings.json`, with existing infrastructure precedence for `TEAMS_WEBHOOK_ADS`. R3 reads only the Ads destination server-side. It never returns a webhook, masked webhook, or fingerprint from its settings API or report metadata. A private destination hash detects drift; the browser receives an opaque random destination revision. Drift increments the config version, clears company approval and disables outbound. Stale writes return 409; the user must reload and explicitly confirm again. The API only accepts a complete MBC+MBI approval for enabled outbound. Custom company sets remain log-only because weekly financial inputs still use these legacy companies.

Outbound requires monitoring enabled, outbound enabled, current-revision confirmation for both companies, a valid current Ads destination, and an explicit HTTPS public app origin without path/query/fragment/credentials. No fallback to ops, another channel or a single-company destination. Migration mode defaults to `legacy`, preserving existing configured weekly sends. An admin must explicitly select `durable`; its outbound flag defaults off and it never falls back. Existing legacy attempts are retained and suppressed on migration. Legacy mode retains the existing full-metrics card and environment destination; it does not acquire durable-mode company/origin/quiet-hour safeguards. Review that disclosure risk before migration. Legacy attempts are marked uncertain before sending; ambiguous failures require manual investigation rather than automatic resend. Switching modes cannot revoke an in-flight legacy request.

Quiet hours use fixed Vietnam UTC+7 hours, default 22–07; equal hours disable quiet hours. Cooldown is configurable 1–10080 minutes, default 60. Quiet-hour suppression is recorded as quiet_hours; cooldown-blocked ledger rows remain pending/retry in the report; they are not automatically scheduled for later. Existing Teams settings for other jobs remain unchanged.

## Stored evidence and delivery

Reports are saved before notification attempts. Delivery records live in `data/job-delivery.sqlite`; keep this file and `report-monitoring.sqlite` on the canonical shared durable data mount alongside weekly report history. Atomic delivery claims use leases and token fencing. Expired sending leases become uncertain and cannot be blindly retried. Only explicit 429 rejection is retryable, at most three attempts with bounded backoff/jitter. Network failures, timeouts and 5xx are uncertain. Final records retain dedupe evidence; capacity exhaustion fails closed. Outbound content is only a generic authenticated report-page link, no business metrics or raw provider errors.

The weekly report page displays delivery mode/status/attempts/timestamps, job monitoring snapshots and owned baseline/observation records. Report evidence labels are translated in the existing libcase report namespace. Job history is execution evidence, not proof of provider freshness. Legacy observations are 7/14-day checkpoints, explicitly observational rather than causal, with unstructured confounders. They are not new P4 3/7-day acceptance evidence.

## Prepared verification (main must run)

- `tests/report-monitoring-settings.test.ts`: actual route to temporary SQLite store; 401/403, defaults, invalid origin, incomplete consent, persistent config, stale writes, destination drift, secret exclusion; delivery integration for log-only, monitoring-only and quiet-hour gating with zero network sends; atomic cross-week cooldown and retention of delivered evidence.
- `tests/report-observation.test.ts`: updated destination contract to admin config; retains company isolation, no fallback, sanitized payload, provider-outcome and observation safety assertions.
- `tests/jobs-delivery-ledger.test.ts`: prior lease/retry/dedupe coverage retained; main's previous pass predates this patch.

No prepared tests were run here, per explicit instruction. Main must run applicable tests/typecheck/build and resolve actual failures before accepting this patch.

## Remaining acceptance gaps / blockers

1. **Source leases and protected catch-up are implemented locally, unverified in this continuation.** See `R3-SOURCE-LEASE.md` for schema v2, durable schedule identity, completion-only outcomes, no-replay semantics, pre-v2 identity containment and storage limits. Safe recovery is still blocked: the app has no exclusive OS flock/process-instance lifecycle proving every old writer cannot resume. There is no unlock/reclaim endpoint or script.
2. **Operator notification human-report workflow is implemented locally, unverified.** Authenticated Super Admin GET/POST `/api/settings/notifications/reconciliation` binds server-side to the current Ads destination approved for both MBC/MBI before ledger access. Historical destinations, unapproved configuration and legacy delivery attempts outside the durable ledger require offline review. The API never accepts a client scope, destination hash, actor or unlock flag. POST enforces same-origin Origin/Fetch Metadata, JSON, a streamed 4096-byte cap, strict schemas, current destination revision, row snapshot and optimistic audit revision. Evidence is a bounded ticket/artifact ID, not a URL or free-text payload. Actor and time are server-derived. Immutable SQLite audit rows retain all revisions; delivered/not-delivered claims are explicitly human reports, never provider proof. Neither conclusion changes delivery state, permits resend, clears locks or overwrites provider evidence. Active/unexpired sends cannot be reconciled. Source lease state is a read-only projection. UI provides translated statuses, visible labels, evidence form, audit revisions and the exact recovery blocker. Jobs links to this workflow; source rows without a provable scheduled identity have an explicit migration-blocked message.
3. **No independent retry/catchup dispatcher.** Retry-due delivery rows require another invocation for the same week. Quiet-hour/cooldown suppression does not enqueue deferred sending.
4. Cooldown is an atomic condition inside the delivery claim update across the weekly company scope. Blocked rows remain pending/retry until another invocation; there is no separate dispatcher. Existing delivered/uncertain evidence is retained rather than overwritten by cooldown status.
5. Destination drift is checked against effective configuration on reads and immediately before send. External credential changes cannot be transactionally locked with a network request; a change during an already active request cannot revoke it.
6. Missing/corrupt legacy observation source files can be collapsed into empty results by existing readers; empty results do not prove absence. This patch does not add durable structured confounders or freshness proofs.
7. Staging restart/multi-process persistence, browser UI behavior, actual scheduler/catchup evidence and approved receipt verification remain unperformed. No live environment was inspected.

`needs_main_action`: review/integrate local patch, run tests/typecheck/build, address failures and the explicit remaining acceptance gaps; verify canonical durable storage and permissions on staging. Do not claim R3 done or deploy all R until exact acceptance is met. Safe disable is outbound=false in admin UI; retain both SQLite files, do not reset uncertain/dedupe evidence.

Prepared in this continuation: corruption/no-overwrite, strict extra-field rejection, password-change denial and server actor tests; `report-weekly-flow.test.ts` exercises the real run orchestration with injected input and mocked senders (save-before-send, legacy dedupe, explicit durable selection, no fallback, send=false). None were run. UI translations and metadata states require main browser verification. The subsequent local continuation adds source-run occurrence identity/protected catch-up and the operator human-report workflow described above; neither is accepted by the historical test totals.

## Continuation verification handoff — not executed

Main must execute the prepared `tests/jobs-source-lease*.test.ts` and
`tests/jobs-notification-reconciliation*.test.ts`, existing delivery/report/settings
regressions, TypeScript/build and browser checks. New coverage includes temporary
SQLite stores, native cross-process claims for one schedule, completed/failed/uncertain
replay suppression, missing migration identity, immutable human audit revisions,
injected evidence/snapshots, actor injection, authentication/password-change/approval
failures, CSRF/body limits, absent quiescence proof and no resend/unlock.
No test, build, server, provider call, notification send, commit or deployment was
performed for this continuation. Main owns browser artifacts and final acceptance.
**R3 is not complete**: offline source recovery protocol/drill, historical-destination
resolution, independent deferred-delivery dispatch and the other gaps above remain.

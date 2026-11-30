# R3 durable source-run safety subset

Implemented subset; **full R3 is not complete**. No deployment, schedule enablement,
provider calls, notification sends, servers, test execution, typecheck, or build performed
for this change. Main must validate before deployment.

## Scope and source-operation review

Explicit allowlist only (not inferred from registry risk labels):

| Job | Reviewed source flow | Existing side effects |
| --- | --- | --- |
| `measure_monitor` | cron handler → `lib/monitor/measure-monitor.ts` → `tagDoctor` / `metaHealth` (diagnostic reads) | snapshot persistence, existing Teams alert |
| `write_outcomes` | cron handler → `lib/writes/job.ts` → `collectWrites`, `measureWindow`, `liveReader` (metrics/resolve reads) | outcome persistence, existing bad-outcome alert |
| `weekly_report` | cron handler → `lib/reports/weekly.ts` → `gatherWeeklyInput`, financial/source reads and local history | report persistence and existing reviewed delivery ledger |

“Read-only” means no advertising-account mutation. These handlers are not side-effect
free and source leasing does not replace notification receipts. Reviewed ledger,
configuration, weekly implementation and UI are preserved. High-risk/legacy handlers
keep their current in-process guards. No provider mutation job is wrapped, enqueued,
retried, or newly scheduled.

## Authority and lifecycle

`lib/jobs/source-lease.ts` uses Node native SQLite at the fixed path
`data/job-source-lease.sqlite`. No environment knobs. Both `startJobRun` and
`withJobTracing` use this authority before appending a running record or invoking a
handler. Protected preflight/blocked requests do not append history. Claims are
serialized by short `BEGIN IMMEDIATE` transactions with FULL synchronization and a
bounded busy timeout; no transaction crosses an await or network request.

Each job has one current row containing a random fencing token, process-instance UUID,
PID, start/deadline, outcome and fixed evidence code. Owner/PID identify an attempt for
operators; PID existence alone never proves quiescence. No actor names, URLs, provider
payloads, result summaries or arbitrary exceptions enter the lease DB. Protected job
history also receives fixed source outcome/error summaries. Strict schema/version,
SQLite integrity and identifier checks fail closed with sanitized errors; corrupt or
foreign databases are not replaced or interpreted as empty.

A timely token-matching finish transitions running → success/failure. A subsequent
ordinary trigger can then claim a new attempt; there is no automatic retry queue.
Duplicate/old-token finishes are rejected before job history can report success.
After five minutes, running → uncertain on the next claim/finish. A late finish records
only `late_success`/`late_failure` evidence and never unlocks the job. Process exit,
restart, timeout, and expired clocks do not authorize reclaim: the old writer may
still execute provider reads, local writes, or notification sends. No background
timer aborts or restarts handlers. If history append fails after claim, the handler
never runs and the claim remains conservative evidence. If history finalization fails,
the lease outcome remains authoritative and history may need reconciliation.

`SourceLease.status()` supplies a sanitized read-only projection, deriving uncertainty
without writing. It exposes no token, PID, or owner. The notification settings reconciliation panel reads sanitized lease state; legacy jobs health/history is not
upgraded to authoritative lease health; it can still show a stale
running record after a crash. Do not infer source freshness or delivery from a lease
success. The lease row retains the latest attempt; v2 scheduled occurrences retain each admitted schedule identity and its completion outcome, not a full source-result audit.

## Durable protected catch-up continuation (local, unverified)

Schema v2 adds `source_occurrence(job,due)` in the **same** SQLite authority.
Migration accepts only the exact v1 schema and retains all existing leases. A claim
inserts the UTC cron minute and fencing token atomically with the lease; dispatch is
not completion. Only a timely token-matching handler finish commits the occurrence
outcome, in the same transaction as lease completion. Claimed, failed, successful
and uncertain occurrences all suppress automatic replay. No outcome is manufactured
from HTTP status, the catch-up JSON file or job-history timestamps. Occurrences are
retained (100,000-row cap fails closed rather than dropping dedupe evidence).

`startJobRun` resolves a normal/tick/manual request to the latest registered UTC
schedule occurrence within eight days. A protected catch-up request must carry the
canonical ISO UTC minute, match the registered cron and be no older than six hours.
Both entry points use this identity and the same atomic claim. Manual invocation is
therefore once per scheduled period; it is not a force-recompute or retry escape.
Jobs without a valid schedule fail closed. No schedules, control flags or outbound
configuration are enabled by this change.

`planCatchUp` now consults the occurrence authority for the three protected jobs,
ignoring legacy `lastRunAt` and dispatch receipts. Legacy jobs preserve their existing
behavior; `markCatchUpDone` still excludes protected jobs. The tick route already
passes the exact catch-up ISO header. A missing occurrence may be dispatched again
until admitted, but only one claimant may execute; an admitted attempt is never
redispatched. The planner cannot treat another HTTP request as actual completion.

A pre-v2 lease row without an occurrence-token binding blocks new scheduled claims,
even when its last status is success/failure. Its original scheduled identity cannot
be proven from history; inventing one risks repeating side effects. This is an
explicit migration/recovery blocker, not permission to clear or replace the row.
Fresh authorities and v2-linked runs proceed normally. Deployments mixing old and
new binaries are unsupported: quiesce callers before upgrade and preserve the DB.

Protected catch-up and notification human-report recording are implemented locally,
not accepted by test execution. **Safe source recovery remains unavailable.** There
is no release endpoint, offline unlock script or automatic reclaim in this patch.

## Operations and recovery boundary

On `SOURCE_LEASE_BLOCKED`, inspect the current lease offline/read-only and correlate
its job/start, owner instance and PID with deployment/process evidence. Preserve the DB
and local job/delivery evidence. An uncertain job remains stopped indefinitely.
A live status check or client boolean cannot release it.

For an incident, the responsible operator must first stop/quiesce **all** callers and
old execution processes, including replicas and in-flight requests, prove the old
writer cannot resume, and reconcile local observations and notification receipts.
Do not delete the DB, clear a row, expire/rewrite a token, kill merely the recorded PID,
or replay the job as a shortcut. This patch supplies no supported release command;
prepare and review a specific recovery procedure with backup, evidence, and rollback,
then exercise a real drill before adding an admin recovery operation. Any future
endpoint must require `super_admin` and server-verified quiescence, not a request flag.

## Deployment limitations

All processes for this app must use the **same persistent local SQLite file** on a
filesystem with reliable SQLite locking. Independent replica disks, ephemeral data
mounts, network filesystems without verified lock semantics, restoring old backups,
DB removal, and old binaries/direct callers that bypass the guard invalidate the
single-authority guarantee. This is not a distributed lease service. Never initialize
a replacement empty file while an old process can execute. Rollback must preserve the
lease DB and quiesce protected scheduling before reverting to code without the guard.
Only the named runner/guard entry points are covered; arbitrary direct library calls
are outside this authority. Notification exactly-once semantics are not established.

## Validation handoff (not executed)

Main should run:

```sh
npx vitest run tests/jobs-source-lease*.test.ts
npx vitest run tests/jobs-delivery-ledger.test.ts tests/report-monitoring-settings.test.ts tests/report-observation.test.ts tests/report-weekly-flow.test.ts
npx tsc --noEmit
npm run build
```

Main independently ran source-lease tests together with R4/access integration: **116 PASS/0 failed** combined checkpoint, then full integrated regression **908 PASS/0 failed/71 skipped**. These totals include other modules and are not source-lease-only counts. Focused lint passed after shared RBAC static-import correction. Runtime/recovery/drill and browser verification remain outstanding.

New tests use temporary SQLite files, actual native child processes loading the real
module, independent connection restart, expiry/no reclaim, stale finish tokens,
sanitized corrupt/foreign schema failures, claim-before-history/handler IO, history
failure containment, unsuccessful handler outcomes, legacy compatibility and durable protected catch-up
containment. They do not contact providers or send notifications. Main owns execution
and broader integration verification; no passing result is asserted here.

## Operator evidence workflow and exact recovery blocker

Authenticated Super Admin GET/POST
`/api/settings/notifications/reconciliation` and the notification settings panel
provide sanitized source lease status plus at most 100 current-destination weekly
notification attempts. Source recovery remains **read-only**. Notification audit
reports are separate from provider receipts and never modify source/delivery locks.
The operator may record a ticket/artifact ID, a human delivered/not-delivered
conclusion and a new immutable audit revision. Server session supplies the actor.

This application does not currently put every protected execution process, replica,
old binary and direct caller under one exclusive OS flock whose process instance
cannot resume after recovery. A PID check, expired clock, operator report, deployment
label or HTTP boolean does not prove that exclusion. Consequently no supported safe
release command can be supplied. Implementing one requires an independently reviewed
process lifecycle/exclusive-lock protocol and a real offline recovery drill. Do not
remove rows or replace the database as a workaround. Main must resolve/accept this
blocker before any claim of full R3 acceptance.

Additional prepared tests (not run):
`tests/jobs-notification-reconciliation*.test.ts`, protected catch-up occurrence tests,
normal/manual/catch-up identity tests, native cross-process schedule claim/replay,
and pre-occurrence migration containment. Main owns all test/build/browser execution.

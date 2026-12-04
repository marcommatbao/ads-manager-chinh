# Bounded reconciliation groundwork

Internal server composition only, based on HEAD 761f367. No HTTP handler, live
provider receipt ingestion, executor qualification, automatic migration or runtime
release integration is supplied. Existing production hard guards remain in force.

## Evidence and terminal cancellation

`ExecutionCoordinator.reconcile` binds immutable evidence to the persisted claim
identity, approval, decision, approver, company, provider, account, exact resource
and authority epoch. Evidence IDs are idempotent only for identical records;
updates/deletes and conflicting reuse fail. References should be bounded opaque
server audit identifiers, never raw payloads or secrets.

`humanEvidence` and `providerReceiptObservation` append observations only. They
are not `independentlyVerifiedProviderReceipt`: that trust ingestion does not yet
exist. Existing `recordOutcome(provider_confirmed)` remains bookkeeping and does
not become verified receipt evidence. Equal budget values, returned requests,
failed submissions, deadlines, restarts and human assertions never free fences.
Submitted or outcome-bearing claims explicitly reject release.

The only terminal release is `released_never_submitted`. It requires a non-null,
exact existing resource binding, exact current epoch, no submission admission or
outcome, and an injected synchronous trusted `VerifyDispatchQuiescence` dependency.
The callback must independently attest the exact dispatch boundary and identity;
there is no default verifier and no client `verified` boolean or owner string.
A callback that merely echoes the supplied binding is a synthetic TEST FIXTURE,
not a qualified live implementation. Do not wire such a callback to runtime.

Scope of the boundary contract is **canonical single coordinator, same SQLite
DB**, with every transport invocation requiring persisted admission first.
This provides no distributed executor guarantee. An integration must independently
prove no alternate dispatcher, stale queue, SDK retry or process bypasses that
boundary. If that cannot be established, do not enable release.

`BEGIN IMMEDIATE` serializes release with admission across OS processes. Release
atomically records durable execution revocation and immutable terminal audit;
admission winning first makes release fail. A release winning first makes old
admission fail. Claims, authorization consumption, fences, attempts and absolute
delta reservations are retained. Same approval/decision cannot execute again.
Only a distinct valid authority can reserve after release, subject to existing
cooldown, attempt and delta caps. Release removes that claim's effective fence
only; other unresolved resource fences and legacy null account quarantine remain.

## Explicit offline candidate migration

`migrateCoordinatorReconciliationOffline(absoluteSourcePath)` accepts only exact
human-ingestion schemas, optionally with exact enrollment tables. All writers
must be stopped; rollback journal mode and no sidecars are required. It retains a
unique backup and produces a separate candidate, compares every original table,
checks restored backup, integrity and foreign keys, and never publishes it.
Old ledgers continue to work unchanged; reconciliation requires the candidate
schema. There is no automatic migration or authority/fence backfill.

Main/operator must inspect candidate and backup, verify deployment code includes
both coordinator and enrollment schema guards, then publish offline under the
normal operational process. Preserve the enrollment marker. Both guards recognize
only the exact reviewed schema combinations/version rows; arbitrary extra tables
remain rejected. Enrollment preparation also preserves this additive schema.
Rollback before any candidate writes can restore the retained original. After
new revocations/audits exist, restoring an old backup loses safety history: stop
writers and reconcile history before any rollback; never blindly downgrade.

## Validation and remaining operational work

Focused tests use temporary SQLite files and synthetic trusted callbacks, block
outbound networking, and race real OS processes against the same database. They
cover release/admit exclusivity, replay denial, retained caps/cooldown, submitted
observation-only behavior, immutable evidence, exact bindings, legacy quarantine,
backup/source row preservation and enrollment exact-schema compatibility.

No runtime ledger was accessed. The reported manual redeploy health 200 and
2026-12-04T10:17:36.570Z start time are user-provided, not independently verified
here. Main still owns build validation, offline migration/publication decisions,
qualified attestation integration and a controlled runtime canary. Submitted
reconciliation remains fenced until independent provider receipt ingestion proves
authoritative terminal state and absence of outstanding competing work; no such
release capability is implemented or claimed here. No live dollars by default.

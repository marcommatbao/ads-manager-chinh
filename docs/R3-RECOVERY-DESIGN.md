# R3 offline recovery: technical blocker and smallest feasible design

Status: design only; safe recovery is unavailable. No source or tests changed;
no tests/build, runtime probes, installation, provider operations or deployment ran.

## Feasibility and exact blocker

The checked Dockerfile uses `node:22-alpine`; its runner installs curl, dcron and
su-exec, with no explicit flock package/version guarantee. The entrypoint ends in
`exec su-exec nextjs node server.js` (line 152), without an execution interlock.
BusyBox may supply flock, but availability, flags and descriptor inheritance in
the actual image were not verified under this task's no-execution constraints.
Host CLI availability would not establish container support.

Node 22 core exposes no flock syscall API. `SourceLease.claim()` returns a token
synchronously and closes its SQLite connection in `claimSourceJob()`; finish opens
a separate connection. Its short transactions protect admission, not handler
lifetime. Existing native-process tests prove durable claims and no reclaim after
expiry, not exclusion of live writers during recovery. Guard tests mock admission.

Running `flock` synchronously then returning releases its lock before handler I/O.
A helper holding the lock while Node executes independently is also insufficient:
helper death can release it while Node continues. IPC readiness, PID/deadline checks
and client assertions do not close that gap. An asynchronous lifetime wrapper would
require changing both entry points, proving cancellation/descendant behavior and
covering every bypass. Adding a release method to today's lease is unsafe.

## Smallest feasible design (requires lifecycle/rollout work)

Use one persistent, app-wide exclusive flock, held by the actual application
process through an inherited open file description. This deliberately permits one
application process, rather than introducing a per-handler worker framework.
Acquire it before starting any protected handler; retain its descriptor until
process exit, including after handler exceptions, HTTP disconnects and lease expiry.
The launcher must exec the application with that descriptor still open; a lock
held only by a supervising/helper process is insufficient. Verify su-exec and
Node preserve it in the exact Alpine image. Fail startup closed if unsupported.
Any child able to continue protected writes must inherit the lock too; disallow
unverified worker/replica/direct-call launch paths. Do not unlock it on lease finish.

Offline recovery opens the same fixed lock file and attempts nonblocking exclusive
flock. Failure means stop, without touching SQLite. Success is kernel evidence only
for writers participating in this protocol; retain the descriptor throughout backup,
validation, transaction commit and verification, excluding application startup too.
Never unlink/rotate the lock file or replace the mounted directory/inode. Require
the same verified local filesystem, data volume and lock identity for all callers.
Legacy binaries require a controlled initial quiescence/rollout: this lock cannot
prove absence of a writer that never acquired it. No HTTP recovery endpoint.

While holding the lock, preserve SQLite-consistent backup and occurrence/delivery
evidence. Add an explicit recovered terminal state and fixed audit evidence in a
reviewed schema migration; compare expected job/token/state inside one transaction.
Recovery acknowledges uncertainty, never invents success/failure or delivery.
Preserve admitted occurrence deduplication: recovery must not replay that occurrence.
Unbound pre-v2 identities remain blocked pending a separately specified policy.
On any validation/backup/transaction failure leave recovery unapplied. Rollback
must retain recovered/deduplication evidence; restoring an older DB is not safe.

## Required acceptance tests (specified, not executed)

1. In the exact Node22 Alpine image, a real application child inherits the flock;
   recovery fails while it is alive, including SIGSTOP and expired lease clocks.
2. Kill the acquisition helper/launcher after exec: the live writer still excludes
   recovery. Test descriptor inheritance through su-exec and permitted descendants.
3. Crash the writer: recovery acquires only after all lock-owning descendants exit.
   No PID/deadline/client input affects this decision.
4. Race two startups and recovery: only one exclusive owner enters; startup stays
   blocked through recovery backup/commit/readback. Unsupported CLI fails closed.
5. Exercise both protected entry points and all three jobs; no handler side effect
   precedes admission. Failure, late finish and history errors preserve exclusion.
6. Recovery rejects changed tokens, foreign/corrupt schema and unbound legacy rows;
   retains occurrences, records explicit uncertainty, never retries the old due time.
   Crash before/after commit yields atomic state and durable dedupe after restart.

Main owns implementation review, exact-image drills, rollout and deployment.
This document does not establish full R3 acceptance or authorize an unlock today.

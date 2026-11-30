# Durable claims for the legacy MCP apply path

Main has integrated the seam into the local `apply_change` handler: current write/company gates, durable claim, one provider invocation, supported status/budget readback, compatibility markUsed projection, fenced settlement and close in finally. Errors after claim retain unknown/submitted and reject replay; unverified kinds return submitted=true/applied=null/needs_reconciliation. This improves the legacy MCP proposal path only; it does not attest R4, grant authority, or promise exactly-once provider execution. Local readiness/claim/actual-handler suite **24 PASS/0 failed**; full/type/build gates tracked separately. No live provider write, data migration, commit/push or deploy occurred.

## Main integration steps (write.ts owned by main)

1. Import `ProposalClaims` and `claimProposalForApply` from `../proposal-claims`. Open the store lazily for apply requests and close it in `finally`. Use the default persistent `data/mcp-proposal-claims.sqlite` on the SAME persistent shared filesystem for every process that can apply. Do not use a per-process, ephemeral, preview, or independent replica DB. Preserve this DB on deploy/rollback. Do not initialize at build time.
2. Keep `requireWrite`, exact confirmation, user/key binding, company/role checks, expiry, provider fingerprint comparison and kind-specific policy checks. Move any safe preflight check before reservation when practical. Do not change the settings defaults or silently open direct writes. This claim does not replace authorization or provider-state checks.
3. Immediately before `applyProposal(ctx, p)`, call:

   ```ts
   const claims = new ProposalClaims()
   // Surround ALL subsequent work with try/finally { claims.close() }.
   const receipt = claimProposalForApply(claims, {
     proposal: p,
     keyId: ctx.key.id,
     userId: ctx.user.id,
     readGates: () => {
       requireWrite(ctx) // Current local permission/key/company gate; no network.
       const current = readSettings()
       return {
         allowed: current.writesEnabled,
         maxWritesPerDay: current.maxWritesPerDay,
         legacyWritesToday: writesToday(ctx.key.id),
       }
     },
   })
   ```

   `readGates` MUST be synchronous and read current local gates, not an earlier captured settings snapshot. No network, await, provider work, raw mutation or JSON writes in that callback. `requireWrite` must remain the application's real policy enforcement; do not treat the `allowed` boolean as a substitute. Do not retain/reuse receipts for later writes.
4. Only after claim returns, invoke the mutation exactly once. Catch every exception after reservation, attempt `claims.settle(receipt, "unknown")`, and fail closed. Never retry the mutation, release/delete the reservation, or fall back to the old handler on SQLite/JSON errors. If settlement itself fails, durable `submitted` still blocks replay. Provider error, timeout, partial result, failed projection, failed verification, or process death may all mean the provider wrote.
5. `verified` requires actual result verification already supported by the provider/kind path. A resolved promise, transport success, or `{ok:true}` alone is insufficient. Preserve existing result-error handling; return failure on explicit provider failure. Without trustworthy verification, settle `unknown` even if the provider returned a result, and expose uncertainty without claiming verified success. Only main's apply handler may invoke settlement. Do not expose it as a tool or reconciliation action.
6. `markUsed(p.id, result)` remains a compatibility projection after external execution. It cannot grant permission or release a reservation. Prefer completing projection and any supported verification before settling verified, so an error can still settle unknown. Close in `finally`; reservation failures never enter provider execution. Do not implement an automatic fallback/retry, including when daily admission rejects.
7. Read-only reconciliation can call `observe(id, keyId)` on an already-open store; it only SELECTs and exposes no claim token. Opening an absent store initializes its schema, so a strictly read-only endpoint must not construct this class on an absent file; keep reconciliation out of read tools in this patch. `submitted` after restart means unresolved, not permission to resume. Reconciliation must never call `settle`, mark JSON used, rerun apply, repair SQL, or issue provider writes.

## Storage and admission

A single SQLite table uses proposal ID as the primary key (stronger than allowing the same ID under another key/hash). Each reservation also binds key, SHA-256 canonical full immutable proposal, random settlement token, Vietnam calendar day, timestamp and status. The hash includes user, payload, summary, provider fingerprint, dates, kind, company, target, and any extra revision metadata; JSON key ordering is insignificant. `usedAt` and `result` are projections excluded from the immutable hash. Reservations never expire, release, get pruned, or import old JSON approvals. A changed payload under the same ID cannot receive another reservation.

`BEGIN IMMEDIATE` serializes current proposal revalidation, local gate reads, daily count and insert across native processes. SQLite uses `synchronous=FULL` and a bounded lock wait. No transaction spans provider I/O. Existing unexpected schema/corruption fails closed; there is no arbitrary schema migration framework. Node must support native `node:sqlite` (as existing repo stores already require).

Daily reservation count includes every submitted/verified/unknown reservation for the key/day. Admission requires `claimsToday + legacyWritesToday < currentMax`. The legacy audit may count the same successful claim again, so allowance is deliberately conservative and can be roughly halved. This avoids silently forgetting pre-upgrade or other audited legacy writes; it is not an exact usage metric. Existing audit readers have their own legacy integrity limitations. Other write paths not integrated with this reservation cannot receive an atomic global bound from it. A trustworthy deduplicated shared ledger is future work, not inferred here. Reservations across processes ARE transactionally bounded even when provider calls are concurrent.

## Fail-closed JSON and compatibility

Existing `{proposals:[...]}` format remains unchanged. Absent files allow initial creation; malformed JSON, invalid root/rows, duplicate IDs, malformed/noncanonical ISO lifecycle timestamps, unexpected status, and malformed used markers reject without rewriting the source. Existing generated ISO timestamps are compatible. A status property is optional; if present only `pending` is accepted. Files containing other added status conventions require explicit review, not silent translation into approval. A single corrupt row currently blocks the whole source, including housekeeping. Old valid used entries remain historical used entries, never trusted approvals or verified claims.

The JSON file and SQLite database are NOT a cross-store transaction. JSON is validated inside reservation and immediately after commit to narrow the race. The existing JSON mutex is process-local; another process may change JSON after either read, or settings/identity may change after gate reads. A detected change after reservation attempts to persist unknown and throws; if that update fails, submitted remains consumed. A later undetected change remains a limitation. There is no atomic assertion that the provider state or JSON stays unchanged until mutation. The handler must use its hash-matched snapshot, never reread and execute a different payload after claim. The SQLite claim provides one-time local admission, not exactly-once external effects, approval attestation, or provider idempotency. Keep durable backups; restoring/deleting an old claim DB can reintroduce replay risk. An old application version ignoring this database must not be used to resume writes after rollback.

## Verification handoff

Tests added in `tests/mcp-proposal-claims.test.ts` use native temporary SQLite databases and JSON fixtures. They cover native two-process contention, claimant exit/restart, replay, settlement fencing, unknown/verified permanence, JSON restoration, owner/revision/payload changes, expiry, malformed lifecycle, corrupt JSON without overwrite, local gates and daily bound, and post-commit cross-store uncertainty. They invoke no provider/network API. Main owns execution: `npx vitest run tests/mcp-proposal-claims.test.ts` and appropriate integration/type checks after inserting the handler seam. These tests have NOT been run by this worker. Cross-process test transpiles local TypeScript in child processes using the already installed TypeScript package; no install is needed.

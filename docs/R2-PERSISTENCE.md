# R2 — Search discovery persistence handoff

Implemented in this slice; **verification pending with main**. No tests/typecheck/build were run by this worker, per assignment. No commit/push/deploy, provider calls, secret inspection, Google/Meta writes or supervisor/job/report changes.

## Implemented

- `types/keyword-discovery.ts`: public session/history contracts. Internal actor and binding digest are excluded from responses and CSV.
- `lib/keyword-discovery/persistence.ts`: strict normalized schema; one stored snapshot per session, append-only selection revisions; compare-and-swap `expectedRevision`; scoped lookup; atomic replacement with file/directory fsync, private files and cross-process exclusive mkdir lock. A malformed/unreadable/oversized store fails closed and is never replaced with empty history.
- `lib/keyword-discovery/sessions.ts`: current server-resolved customer/connection binding; create persists the actual collected snapshot; cache key includes full request plus current target/context/targeting quality. Provider parent/account checks precede cache use. Reopen/save/export re-read current provider target access. Account/credential/connection changes reject old bindings; binding checked around provider work and after persistence. Current actor comes from session user ID, never request input.
- `lib/keyword-discovery/http.ts`: shared authentication/company/module check, bounded body parsing and sanitized replies.
- Discovery routes: POST creates independent stored session (also returns `data` snapshot for compatibility); GET root lists current company/binding history; GET `[id]` accepts optional positive `revision`; PATCH accepts only `{company,expectedRevision,selectedIds}`; GET `[id]/export` requires company and exact revision, CSV only. Selection IDs must be unique and belong to stored snapshot. Replay/conflict returns 409. Empty selected export returns 422. Export uses stored selection and snapshot only, escapes formula cells and includes session/revision/stale/expiry metadata. No-store on responses.
- Panel: history/reopen, explicit saved revision, save selection, unsaved export disabled, server CSV fetch, conflict/reopen recovery, stale warning, independent history loading/error/empty states, scope remount and async generation guards. Old history retains its original company/account/range visibly even when opened from a different date filter. Existing target picker behavior preserved.
- `service.ts`: removed the obsolete no-durable-session limitation only. Shared/account negative coverage and provider runtime limitations remain explicit.

## Policy and recovery

Admin-configurable policy lives in the same private `schemaVersion: 1` store, under optional `policy` and append-only `policyAudit` fields. Legacy v1 stores without these fields remain readable with defaults; malformed policy/session data fails closed, preserving bytes. New metadata is an additive v1 extension: older binaries with strict v1 validators cannot read the extended store; rollback must use a compatible binary or an operator-validated pre-upgrade backup, never silently discard archive/audit metadata.

`/api/settings/keyword-discovery` GET/PUT requires server `super_admin`, no forced password change/SEO identity, and existing `/settings/automation` plus `/google-search` module authorization. PUT requires same-origin and strict `{expectedRevision,policy:{cacheMs,retentionMs}}`. Policy CAS, actor/time/before/after audit and session expiry tightening commit under the existing cross-process lock and atomic fsync replacement. The audit is embedded in this store to avoid a second-file partial commit; it is not integrated with the generic settings audit/rollback UI. No environment setting or new secret exists.

Fresh cache TTL: **1–60 minutes**, default **15 minutes**. Retention: **1–365 days**, default **30 days**; this is an **archive-review threshold** (`archiveDue`), not an automatic deletion/archival schedule. Expired evidence remains retrievable. There is no silent stale fallback; internal explicit stale helper remains capped at 24 hours and excludes archived sessions. New sessions capture expiry from original source `readAt`; cache-derived copies also inherit the source expiry cap. Legacy sessions are capped at the old 15-minute TTL. Policy edits pin the minimum of prior captured expiry, prior policy, and new policy; shortening then lengthening cannot revive old evidence. Snapshots/selection revisions are never rewritten by policy changes.

POST `/api/google/keyword-discovery/[id]/archive` accepts only `{company,expectedRevision}`, checks same-origin, existing company/module authorization and current provider context/binding, then archives via CAS under the same lock used for selection writes. Actor is server-derived. Archive metadata records actor/time/exact latest revision; snapshot, original revisions and IDs remain intact. Repeated archive/selection writes fail closed with `SESSION_ARCHIVED`; concurrent selection/archive cannot both win for one expected revision. There is no unarchive or hard-delete endpoint. Approval/claim records in supervisor storage are untouched.

Root history hides archived sessions unless `includeArchived=true`. Archived sessions remain reopenable at original revisions, subject to current company/provider/binding access, and CSV export remains available **as historical evidence**, with explicit `archived`, `archived_at`, stale and expiry metadata. Archived session views always return `stale:true`, `executionEligible:false`, and `expiresAt` no later than archive time. The panel disables selection/approval, offers evidence export, and exposes an archive confirmation plus history toggle. Stale unarchived sessions likewise cannot become valid execution evidence from a TTL increase.

Hard limits: **200 active sessions**, **100 revisions/session**, **32 MiB total store including archived evidence and policy audit**, **5,000 candidates/snapshot**. Archive frees an active-count slot only; it does not reclaim bytes. At the total byte cap even archive/policy edits can fail `STORE_CAPACITY`, and oversized existing files fail `STORE_UNAVAILABLE`; no eviction/reset/bypass is attempted. An operator-approved durable storage expansion/migration is needed when retained evidence fills capacity. No unlimited-capacity claim is made.

Storage path: `data/keyword-discovery/sessions.json`; deploy must persist this directory. Same-path atomic mkdir locking works between Node processes on a shared local filesystem. It is not a distributed database guarantee for unrelated hosts/filesystems. Locks wait approximately two seconds, then return STORE_BUSY. A killed process may leave `sessions.json.lock`; locks are **never stolen** using elapsed wall time. Recovery requires the operator to stop/quiesce discovery writers, verify no writer owns the lock, back up/validate the JSON, then remove only the orphan lock directory. Do not reset/delete the store to fix a lock. Interrupted atomic replacement keeps old/new valid JSON; orphan private `.tmp` files can be reviewed after quiescence. No automatic stale-lock recovery or crash-kill verification is claimed.

Binding digests are internal SHA-256 values over the effective connector identity/configuration, including credential material; raw values are never persisted or returned. Treat the private store and backups as sensitive internal data. Secret-derived digests never reach browser, log or CSV. Rebinding away then back to the identical effective configuration restores its binding (no monotonic revocation epoch exists). Tenant permissions are checked anew on every HTTP request. Provider revocation remains subject to provider authorization responses; no cached health status grants access.

## Deferred / blockers before claiming all R2 complete

- Shared/account-level negative inventory was added by main after this worker slice in `shared-negatives.ts`, following installed v23 shared-set references and bounded fail-closed scope checks. Main combined discovery suite **55 PASS**. Live GAQL/provider coverage remains unverified; cap/error states are partial/unavailable. Phrase/broad semantic conflict handling and all negative-source qualification remain release gates.
- PMax review/theme export is owned elsewhere, outside this slice. No Search keyword semantics added to PMax.
- Background refresh/checkpoints/coalescing/durable quota, XLSX export, automatic retention processing, generic settings audit UI integration, monotonic connection revocation epoch, distributed transactional storage and browser interaction/responsive UAT are not implemented here. Existing quota admission remains process-local; current-context verification uses a separate bounded 30/minute allowance, while analyses retain 3/minute; both share the one-active-read/account guard.
- R4 owns approval/apply/write authority. This change does not modify supervisor modules. **R4 integration gate:** every preflight/approve/execute must re-read the latest session view, reject `stale`/`archived`/`executionEligible === false` and enforce `expiresAt`; never rely only on an earlier approval snapshot. Archive leaves historical claims intact. Latest-read versus provider-write coordination/atomicity belongs to R4 and is not proven by this patch. No claim of whole-R2 completion, provider runtime correctness or deployment readiness.
- Main must run sequential verification below, inspect runtime persistence mount/permissions and canonical staging, and complete the other slices before any deploy. Do not deploy solely on this worker handoff.

## Authored verification (not executed)

New policy/archive tests (authored, not executed): real temp stores, policy/admin/module/origin/strict-input denial, policy CAS race and durable actor audit, legacy v1 and restart, expiry tightening/increase and cache-copy cap, retention review semantics, malformed policy byte preservation; archive CAS against selection, binding/access denial, actor capture, historical revision preservation, default hidden/toggled history, archived selection/cache/execution ineligibility, marked CSV evidence export, active count recovery and total-byte cap refusal.

Existing tests: separate bounded verification admission; persistence real temp store, cold-process read/restart, simultaneous child-process CAS race, corrupt schema/bytes preservation, non-stolen lock, tenant/account rebind isolation, TTL/context cache boundary, immutable selected/formula export, forged selections and session/revision capacity; cache orchestration verifies current target on hits and rejects binding changes; route integration uses real temp store with synthetic auth/provider to verify deny-before-lookup, strict fields, server actor, conflict and exact revision CSV.

Existing route test mock updated from collection to persisted session creation; existing discovery/planner/access/targets/UI fixtures remain available. Browser click-through coverage remains pending; static UI rendering does not prove save/reopen conflict interactions.

Main commands, **sequentially**:

```sh
npx vitest run tests/keyword-discovery-policy.test.ts tests/keyword-discovery-archive.test.ts
npx vitest run tests/keyword-discovery-persistence.test.ts tests/keyword-discovery-session-cache.test.ts tests/keyword-discovery-session-routes.test.ts
npx vitest run tests/keyword-discovery-*.test.ts tests/keyword-discovery-ui.test.tsx
npx tsc --noEmit
npm run lint
npm run build
```

Then perform fixture/staging UI checks: create → select → save r2 → export r2; concurrent tab save produces 409 then reopen; change company/range while request is pending; remove provider access/rebind account and verify reopen/save/export blocked; stale warning/export metadata; empty/history failure; keyboard and 375/768/1280px layout. No provider mutation should occur. Use only canonical staging after its actual target/configuration is verified by main.


## Main handoff — policy/archive follow-up

No test/typecheck/lint/build/server/provider call, commit, push or deploy was performed for this follow-up. Tests above are authored evidence, not passing results. Main owns execution of checks and all-R completion before deployment. R3 jobs/notifications and R4 supervisor modules were not edited. Additive public session/history fields live in `types/keyword-discovery.ts`; export formatter/route includes archive evidence metadata. Settings editor is mounted on the existing automation settings page.

Browser checks still needed: policy forbidden/loading/conflict/reload; archive with unsaved selection disabled; confirm exact revision; conflict against another tab; archived history toggle/reopen; archived evidence CSV while approval and selection controls stay disabled; retention review marker; keyboard and responsive layouts. Confirm R4 latest-session enforcement at approve and execution, including an approval created before archival or policy tightening. Keep deployment on hold until all R gates pass.

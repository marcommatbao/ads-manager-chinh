# R4 supervised EXACT keyword actions — code and fixture evidence

Scope: original implementation for one Search ad group and at most 20 positive ENABLED EXACT additions per immutable discovery revision. No budget coordinator, generic mutations, negatives, broad/phrase additions, LLM, Meta path, credential changes, or automation activation. This is the keyword slice of R4, **not R4/pilot completion**.

No actual Ads test account has been verified. No live read, live write, deployment, or runtime qualification was performed. The existing budget guard `EXECUTION_COORDINATION_UNVERIFIED` remains untouched. This implementation has its own fail-closed gate with that reason code.

## Authority and boundaries

- New `lib/supervised-keywords/` contains strict domain schemas, server-built diff service, dedicated SQLite authority, private SDK bridge, server session authorization and bounded HTTP handlers.
- SQLite is `data/supervised-keywords/authority.sqlite`; parent directory mode 0700; WAL, FULL synchronous, 5-second busy timeout, `BEGIN IMMEDIATE` for every mutation. Node 22 with `node:sqlite` is required. Missing SQLite support/storage errors fail closed; no JSON/memory fallback in runtime.
- Tables: `keyword_policy`, `keyword_approvals`, `keyword_executions`, `keyword_execution_items`, append-only `keyword_execution_events`. Plan JSON and SHA-256 are immutable. Mutable state, actors and receipts are separate. Approval approval/revoke/claim and policy updates record events.
- Unique `(session, revision)` permits one validated plan per revision; an expired or failed revision requires a new discovery selection revision and new preflight. There is no reapproval/replay of a consumed claim.
- Transactional claims consume approval, reserve per-company daily submission allowance and per-target cooldown, and reserve unique account/ad-group/normalized-text/match identities together. Failed/unknown claims keep all reservations. No network or await occurs inside SQLite transactions.
- Undo has its own single-use claim and counts against daily submission allowance. It bypasses addition cooldown so a human can remove verified tool-created resources promptly; it does not release original identity/quota reservations. The last undo submission contributes to the cooldown observed by a later addition.
- Native independent-process fixture races demonstrate a single SQLite file's behavior. They do **not** prove shared persistence across runtime hosts/containers, network filesystems, a restart/mount arrangement, or that all other executors participate in this authority. No authority migration was run against any environment.

## Trusted input and validation

All routes obtain actor/role/company access from `getCurrentUser`, reject password-change sessions and external `seo_` identities, and enforce the existing discovery tenant/module access plus an admin role. They never accept an actor, metric, credential binding, text, target, operation, or resource name from action requests. Mutations require an exact same-origin Origin header. Responses are private/no-store and serialize only safe reason codes on failure.

Preflight loads the latest server-persisted discovery session using the current credential/connection binding; it does not trust a browser snapshot. It checks requested revision, source TTL, selection size/duplicates and exact candidate eligibility, and builds the diff from persisted candidate IDs. Current adapter evidence must match company/account/campaign/ad group/binding, Search type, enabled parents, fresh context, complete inventory and complete negatives. Existing positive exact keywords, including paused rows, block additions. Exact equality and conservative phrase/broad negative overlap block additions. No re-enable of paused keywords or unsupported negative semantics is inferred.

Adapter `validateExact` sends SDK `validate_only=true`, `partial_failure=false`, EXACT positive ENABLED creates, before the plan can be saved or explicitly approved. Approval binds hash, policy revision, target, session revision, diff, actor and a maximum five-minute TTL bounded by discovery expiry. Execute reloads latest session, verifies unchanged selection/current context, repeats validation, rechecks current authorization and fresh evidence, then atomically claims. No automatic submission retry is provided.

The existing discovery source is a separate JSON read/selection store. The immutable approved plan becomes the SQLite action authority; discovery is reread before claiming, but these two stores are not one distributed transaction. Runtime qualification must assess integration of selection/revoke behavior and every writer; no cross-store/coordinator guarantee is claimed from fixtures.

## Runtime remains disabled

`runtime.ts` deliberately supplies an attestor that returns `null`. Neither an environment variable, the policy API nor a browser flag can replace it. An operations-owned attestor must eventually provide independently established, expiring evidence bound to exact target, current binding and policy revision for:

1. Actual approved staging/test-account identity and isolated destination.
2. Shared durable execution authority and participating executor coverage, including crash/restart/mount drills.
3. SDK/connector contract qualification, including retry/unknown semantics.

A nonempty string in fixture attestation is **synthetic test evidence**, not production or staging verification. There is no endpoint to set evidence or mark this gate verified. A future attestor implementation requires separately verified evidence and code review; setting admin policy `enabled=true` does not open the gate.

The collector originally reported all shared/account negatives as partial. Main subsequently added bounded campaign/account shared-set reads with installed-v23 schema evidence and fixture tests; complete now means only all bounded reads succeeded without caps, **not live provider qualification**. Partial/unavailable sources still block preflight. Qualify real negative coverage on the exact staged target before pilot; fresh evidence is rechecked after potentially slow validation.

The private Google adapter uses installed `google-ads-api` services and the existing customer/connector. Writes use an explicit 15-second timeout and `retry:null`; no shared SDK configuration is modified. There is no generic mutate endpoint or budget-action coercion. Fixtures mock the SDK service and do not invoke Google RPCs. Gateway-level retry/idempotency semantics remain a live qualification requirement.

## Receipt, uncertainty, reconciliation and undo

States: `validated → approved → claimed → verified`; `validated/approved → revoked`. Submission failures/timeouts/readback mismatches produce `unknown`; a process dying after claim leaves `claimed`. Neither state permits another submission. Receipts are persisted before readback. Receipt resource names must match exact account and ad-group criterion parent and item count.

Readback checks every resource name, full literal text, EXACT match, positive flag, ENABLED status and company/account/campaign/ad-group parent. Reconciliation only reads, checks current target/binding/evidence and can promote a durable receipt to verified. If a process dies before receipt persistence or a create times out without a receipt, equal keyword text is insufficient ownership proof: the claim remains unknown for operator investigation. No automatic adoption, retry or reservation release occurs. Reconciliation remains available under a disabled/kill-switch policy when independent runtime evidence is valid; it never bypasses the runtime attestor.

Undo requires explicit human confirmation, current authorization/policy/gate, verified tool-created receipts and unchanged current full resource preconditions. It removes only those resources, then verifies active-resource absence. An uncertain undo becomes `undo_unknown` (or remains `undo_claimed` after a crash); subsequent reconciliation is read-only. No automatic retry is permitted. Paused/edited/reparented/nonpositive resources fail the precondition. **Undo cannot restore spent money, past traffic or learning.**

## HTTP contracts

All bodies are strict JSON, bounded to 64 KiB; IDs are UUIDs and hashes are 64 lowercase hex characters. All action endpoints use POST under `/api/google/keyword-discovery/[id]`, with `[id]` the discovery session ID.

| Route | Body |
| --- | --- |
| `preflight` | `{company, expectedRevision}` |
| `approve` | `{company, approvalId, hash, decision:"approve"\|"revoke", confirmed:true}` |
| `execute` | `{company, approvalId, hash}` |
| `reconcile` | `{company, approvalId, hash}` |
| `undo` | `{company, approvalId, hash, confirmed:true}` |

Successful responses expose `approval` with immutable diff, target, revision, hash, expiry, state and receipt names; never credential binding or internal attestation/actor metadata. `unknown` is a successful durable state response, **not proof of provider success**.

Optional new `/api/settings/keyword-execution` accepts GET and PUT only for a current `super_admin`. Default policy is disabled, kill switch ON, no targets, daily limit 1, one-hour cooldown. PUT body: `{expectedRevision, policy:{enabled,killSwitch,targets:[{company,account,campaign,adGroup}],dailyLimit,cooldownMs}}`. Server assigns the next revision; stale updates conflict. Policy limit is 1–20 submissions/day and cooldown 1 minute–24 hours. Every policy change invalidates approvals from the previous revision. No evidence/secret/environment fields are accepted.

## Main integration and verification handoff

`KeywordDiscoveryPanel` now mounts `KeywordApprovalEntry` only for a nonempty server-saved selection matching the local IDs exactly, while the discovery session is fresh and no discovery request is pending. Dirty selections hide/unmount all approval controls. The panel is keyed by company/session/revision, so a new scope or saved revision discards local approval and confirmation state. It does not restore an approval after a reload; no new approval lookup/mutation endpoint was added. Preflight remains server-authorized and blocked by the null runtime gate.

The entry supplies vi/en Google translations, human reason wording/fallbacks, explicit confirmations and the irreversible warning. Discovery wording separates read/save/export from the unavailable guarded execution path. The panel uses existing Button/tokens, labelled controls, status/error announcements, a timer for expiry and generation guards against late responses after unmount/scope change. Runtime evidence is never manufactured by the UI.

Automation settings now includes `KeywordExecutionPolicyPanel`. Its authenticated GET/PUT API retains current `super_admin`, password-change and external-user checks, and checks existing automation/Search route access before opening the policy authority. The editor sends only expected revision and the exact supported policy fields/target IDs. Conflicts lock edits until reload. Runtime qualification is displayed as unavailable and has no input or evidence flag. Policy enable does not open execution. No generic operation UI was added.

Meta execution is deferred. This integration does not complete the overall R4 pilot, other R milestones or deployment readiness. Verified isolated test account, shared durable authority/executor coverage and provider/adapter qualification remain blockers.

Integration fixtures added in `tests/supervised-keywords-integration.test.tsx` render actual components for vi/en, saved/dirty/revised scope, blocked wording, unknown/expired approval states and human error fallback. **These integration changes have not been tested by this worker: main explicitly owns test execution.** The earlier 93-test result below predates this integration and must not be presented as verification of these edits.

Fixture verification commands:

```sh
npx vitest run tests/supervised-keywords*.ts
npx tsc --noEmit --incremental false
npx eslint lib/supervised-keywords components/search/KeywordApprovalPanel.tsx app/api/google/keyword-discovery/\[id\]/{preflight,approve,execute,reconcile,undo}/route.ts app/api/settings/keyword-execution/route.ts tests/supervised-keywords*.ts
node scripts/check-gaql-dates.mjs
```

Tests cover strict API schemas/CSRF/confirmation/sanitization, policy permissions/CAS, trusted actors, immutable diffs, TTL/stale/company/parent/binding/conflicts, concurrent and native cross-process claims, quota/cooldown/identity reservations, replay, crash/restart, malformed receipts, full readback, uncertain create/undo, read-only reconciliation and SDK request envelopes. UI fixtures render the component with supplied labels and escaped candidate text. Runtime behavior, real account isolation, provider permissions and Google/gateway semantics are not qualified by these tests.

Local fixture results (28/11/2026): 93 new tests passed across five files, including native child-process races. Related discovery regression also passed (55 existing tests in the combined run). Scoped ESLint and GAQL date checks passed. Repository-wide TypeScript (`tsc --noEmit --incremental false`) passed; no build, live account calls, staging changes or deploy are part of this handoff. All runtime/pilot gates above remain unverified.

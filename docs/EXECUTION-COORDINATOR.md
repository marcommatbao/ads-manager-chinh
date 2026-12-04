# Transactional execution coordinator foundation

Not wired to execution. Automation stays OFF and `EXECUTION_COORDINATION_UNVERIFIED` remains in approval-store. No existing approval records are imported or consumed by this foundation. The coordinator now enforces SQLite-registered approval authority and current revision/source bindings transactionally. Trusted ingestion and execution integration remain absent; arbitrary incoming objects are not approval evidence.

`ExecutionCoordinator.reserveAndClaim` uses built-in `node:sqlite` and `BEGIN IMMEDIATE`. A single durable row is both reservation and permanent uncertain claim, keyed globally by approval ID. Exact replay returns `already_claimed`, which MUST NOT authorize a provider call. Identity changes fail closed. There is no release or retry API. Outcome bookkeeping never grants execution or frees quota. No provider calls, raw payload storage, environment configuration or business threshold decisions are included.

The internal constructor defaults to `data/automation-execution.sqlite` under app cwd; only trusted server composition/tests may supply another absolute local path. Never expose path configuration via HTTP. Tests use isolated OS temp directories, never app data. This is a single-host local-filesystem coordinator, not cross-host/network-filesystem coordination. All executors must use the same file. Durable hosting requires persistent local storage with appropriate filesystem permissions and backups; SQLite FULL synchronous commits still depend on filesystem/device guarantees. Claims grow without automatic pruning. SQLite uses rollback journaling and a bounded 1500 ms busy timeout; busy/corrupt/storage failures return a sanitized unavailable error.

Campaign exclusion includes company/provider/account/campaign; one claim per UTC day plus policy cooldown. Daily quotas count all providers/accounts per company/UTC day; run quotas count company/run/UTC day. Limits must be explicit finite bounded values (matching current policy bounds); zero caps deny new claims. Policy identity and normalized source scope/hash are mandatory and persisted internally, never returned. Source hashes are supplied opaque values, not inferred algorithms. Request projection excludes unknown properties. Canonical UTC timestamps are required; future source reads, expired requests and persisted future claim clocks fail closed. Replay still requires a currently valid request; expiry never releases its permanent claim.

Runtime verified locally: Node 22.23.2, built-in experimental SQLite 3.51.3. Dockerfile currently uses floating `node:22-alpine` in all stages. Main pulled the image, but a bounded no-network probe could not start because Docker host reported cgroupv2 invalid state while applying resource limits. No resource protection was disabled; no app stack was started. Image SQLite compatibility and future Next standalone wiring remain unverified. A full application build does not prove this dormant module is bundled. Before wiring, verify the actual runtime supports `node:sqlite` without flags and the server-only bundle externalizes the builtin. No dependency was added.

Focused verification: 10/10 tests PASS and scoped ESLint PASS. Tests launch actual competing OS Node processes against the same temporary DB for campaign/daily/run contention, restart replay and identity conflicts. A child killed with SIGKILL inside an uncommitted transaction leaves no phantom claim/quota when reopened. Other checks cover scoped quotas, failed INSERT rollback, cooldown, corrupt DB, busy locks, invalid dates/limits and future clocks. Main full suite before the extra crash test: 239 PASS / 71 skipped; final focused suite and TypeScript rerun pass. Future wiring remains a separate deliverable.

## Absolute budget delta ledger (dormant)

Requests now require decision ID, approval snapshot hash, registry scope/hash, policy revision identity, provider/account/company/campaign, run ID, currency, budget kind and before/proposed budgets. All are bound into immutable claim identity; changing any binding on replay conflicts. Only campaign daily budgets are supported. Budgets must be finite positive safe integers in **minor currency units**. Currency must be an uppercase ISO currency recognized by the runtime ICU currency registry; arbitrary three-letter codes fail closed. Existing decision/provider amounts must be explicitly converted and verified before any future integration; this module never guesses major/minor units or rounds amounts.

Both `maxAbsoluteBudgetDeltaPerDayMinor` and `maxAbsoluteBudgetDeltaPerRunMinor` are mandatory nonnegative safe integers, with run <= day. No business defaults were introduced. Zero budget caps permit only zero delta (mutation caps still apply). Delta is `abs(proposedBudgetMinor - beforeBudgetMinor)`; increases and decreases cannot offset each other. Reservations aggregate by company + ISO currency + UTC claim day, and additionally run ID for the run cap. They span providers/accounts. Different currencies have separate ledgers: there is no exchange conversion or pooled mixed-currency sum. Mutation-count quotas remain company-wide across currencies.

Claim insertion, budget reservation, cap checks and campaign exclusion share one SQLite BEGIN IMMEDIATE transaction. Totals use BigInt addition, avoiding unsafe floating-point sums near MAX_SAFE_INTEGER. Old claims without monetary reservations block new same-company/day claims rather than silently count as zero; existing rows are not backfilled. This is not a production migration.

## Immutable outcomes and reconciliation

`recordOutcome` accepts an internal event ID, claim ID and unknown/timeout/provider_confirmed kind. Unknown and timeout remain `needs_reconciliation`; a claim without any outcome does too. Exact event replay is idempotent, changed event identity conflicts. After a provider-confirmed event, new events conflict; replay of earlier exact events stays idempotent. SQLite triggers forbid UPDATE/DELETE of outcome rows through normal SQL, and a unique partial index allows only one confirmed outcome per claim. This is application bookkeeping, not tamper resistance against a filesystem/database administrator.

Confirmation requires a nonempty opaque provider receipt ID supplied by trusted server code. The coordinator does **not** verify that receipt with a provider. Before activation, a provider-specific verifier must establish authoritative receipt provenance, binding to this exact claim and intended mutation, and sanitize the stored identifier. Observed budget equality is not accepted as execution proof. No outcome releases reservations, permits retry, or removes claims, including confirmed outcomes.

## Activation blockers and validation

The existing executeStoredApproval hard guard is unchanged. No HTTP mutation endpoint, provider call, adapter activation, live-data migration or policy editor change was added. A pure preflight was deliberately not added: a detached preflight cannot close the authorization race against existing JSON approvals/policy/source stores.

**SQLite approval authorization/consumption and revision/source checks now share the claim transaction, as described below.** SQLite coordination is NOT atomic across JSON files. Before activation, trusted ingestion must establish approver rights, decision provenance, snapshot registry/hash, current policy revision/enabled flags, source freshness, budget units and explicit business-approved delta limits, and keep subsequent policy/source invalidations authoritative in SQLite. No default policy currently supplies the new delta limits; missing values deny coordination. Receipt verification and actual beta runtime/storage/standalone-bundle validation remain main-agent work.

Focused validation for this extension: 18 tests passed, scoped ESLint passed. Actual OS processes contest mutation and absolute-delta day/run caps; increasing/decreasing deltas compete without netting. Tests cover monetary/provenance replay mismatch, independent currencies, safe-integer accumulation, rollback of budget insert, restart retention, uncertain quota retention and concurrent conflicting outcome writers. All databases are isolated temporary fixtures. Full application suite/build and beta checks are outside this delivery.

## Server policy limits projection (dormant)

`AutomationPolicy.absoluteBudgetDeltaCapsByCurrency` maps explicit supported uppercase ISO currencies (the same runtime ICU registry as the coordinator) to exactly `maxAbsoluteBudgetDeltaPerDayMinor` and `maxAbsoluteBudgetDeltaPerRunMinor`. Both are nonnegative safe integers in that currency's minor units, with run <= day. Zero allows only zero delta; there are no monetary defaults or currency conversions. Unknown currencies, prototype keys, malformed records, extra cap fields and major-unit field names are rejected. Numeric values carry the declared minor-unit contract; this layer cannot detect an upstream caller incorrectly labeling a major-unit integer.

Legacy policies remain readable with an empty map. Defaults remain draft/OFF with no caps. Draft saves retain the map in policy/audit projections and generate a fresh revision, including cap-only changes. Under the existing file lock and expected-version check, omitted maps from older clients preserve the current map; an explicit empty object clears it, while null/undefined are invalid. The current policy editor spreads the server policy into its save payload, so unrelated edits retain caps without UI changes. It does not provide a cap editor. Saves still force draft/OFF and require subsequent trusted approval outside this step.

`coordinatorLimitsFromPolicy(trustedPolicy, explicitCurrency)` is a pure server helper in the filesystem-backed policy module. It revalidates the policy, requires approved status, nonblank owner, global/apply enabled and an own cap entry for that currency, and projects count/cooldown/monetary limits. A caller must supply policy from trusted storage: this function cannot establish approval provenance from an arbitrary object. It does not read source/approval state, claim quota, import JSON into SQLite, or authorize execution. No call site wires it to execution. The `executeStoredApproval` hard guard remains unchanged. The SQLite current revision registry described below must be maintained by trusted ingestion alongside all other activation prerequisites; a detached projection is not that authority.

Beta access, live Meta tests, runtime deployment validation and activation remain deferred. No migration, provider access, service or environment-secret access is required by this change.

Local verification for the policy extension: 82/82 tests passed across policy validation, draft store, trusted limits helper, policy route, settings-response, execution coordinator and approval-store regression suites (7 files). Scoped ESLint, TypeScript (`tsc --noEmit`) and whitespace checks passed. Tests use temporary policy/audit files and SQLite fixtures, with no beta/provider calls.

## Transactional approval authority (dormant)

All authority tables live in the **same SQLite file** as claims, reservations and outcomes. No HTTP endpoint or JSON importer exists. These methods are trusted internal server APIs, not proof verifiers; callers with access can grant authority. Never forward an HTTP body, arbitrary decision object or caller-provided approver ID to registration. Filesystem/DB administrators remain outside the tamper-resistance boundary.

Trusted ingestion sequence:

1. `registerCurrentPolicy(company, revision)` records the current company policy revision. Exact current registration is idempotent; a superseded revision cannot be reactivated. Every relevant policy change, including disabling apply or switching to draft, must publish a fresh revision before new claims are allowed. A disabled/draft revision must receive no authorizations. This is an explicit revision registry, not a complete SQLite policy editor or policy evaluator.
2. `registerSource(request, sourceExpiresAt)` registers an immutable registry scope, company/provider/account/campaign, policy revision, hash, canonical read time and independent expiry. Reusing a scope with changed binding/expiry conflicts. `invalidateSource(scope)` irreversibly invalidates it; a replacement needs a new scope. The collector must establish hash provenance, source freshness and the allowed TTL; the coordinator does not inspect payloads or infer TTL. Supersession requiring old-source rejection must invalidate the old scope. Expiry is checked during claim even when the approval has a later expiry.
3. `registerAuthorization(request, approverId)` registers a globally unique approval ID and unique decision ID with an immutable canonical request identity, approver and expiry, initially approved. The identity binds all declared request fields, including limits, monetary units, before/proposed budgets, run, source provenance and policy revision; the approval ID is the primary key. Unknown extra properties are excluded. The trusted service must resolve the real decision, verify approver rights and snapshot binding, project current approved/enabled policy limits and establish all business guards before registering. There is no arbitrary `verified` boolean. Exact registration replay is idempotent and **never resets terminal state**. Changed approval identity, approver, or a second approval for the same decision conflicts.

`reserveAndClaim` takes `BEGIN IMMEDIATE` before reading authority/current revision/source and rechecks time after acquiring the write lock. A new claim requires exact immutable identity, approved unexpired authorization, current policy revision and a current matching unexpired source. It transitions approved → consumed in the same transaction as quota checks, campaign exclusion, permanent claim and monetary reservation. Any denial or insert failure rolls everything back, leaving neither quota nor consumption. Replay requires a matching consumed authorization and current source/policy, returns only `already_claimed`, and cannot authorize another provider call. Legacy claims without authority fail closed; no backfill occurs.

`revokeAuthorization(approvalId)` also uses `BEGIN IMMEDIATE`, permits only approved unexpired authority and transitions it to revoked. Against a competing claim, exactly one can commit: revoke wins and claim denies, or claim consumes and revoke denies. Revocation never releases a claim/reservation. SQLite triggers prohibit authorization identity edits/deletion and terminal-state resurrection, and source binding edits/deletion/reactivation. Registration replay does not reapprove revoked or consumed authority.

Integration limit: this transaction protects **only registered SQLite state**. Current JSON policy, approvals, decisions and snapshots remain separate, unchanged and non-atomic with SQLite. A one-time copy or delayed JSON sync would reintroduce stale authority. Activation requires a trusted authoritative ingestion/update protocol for policy changes, source invalidation and approval/revocation; it must not let JSON updates bypass SQLite. No live policy ingestion, approver authentication/authorization service, decision verifier, source collector bridge or provider receipt verifier was implemented. `executeStoredApproval` still throws `EXECUTION_COORDINATION_UNVERIFIED`; apply stays OFF and legacy routes are unchanged. Beta/runtime/storage validation and live Meta tests remain deferred.

Focused verification for this change covers actual competing Node processes for revoke/claim (eight races), revision invalidation and anti-reactivation, source invalidation/expiry, approval expiry, missing authority/identity mismatch, duplicate approval/decision replay, terminal immutability, authorization/reservation insert rollback and denial without quota/consumption. Existing campaign/count/delta/currency/outcome guards remain tested. All databases are temporary fixtures; no real migration, service, network/provider, deploy or full build is run.

## Milestone 1A: durable admission hardening (disabled groundwork)

This section supersedes the earlier campaign-only exclusion and implicit minor-unit descriptions. Production integration remains absent: `EXECUTION_COORDINATION_UNVERIFIED`, approval-store, evaluator and canary are unchanged. No standing execution authority is established by these helpers. Live business limits remain unspecified.

Requests now require `moneyScale` (explicit integer units per major currency unit, a power of ten from 1 through 1,000,000,000), `authorityEpoch`, and `budgetResource` (exact collector-established Google `customers/<id>/campaignBudgets/<id>` or explicit null). Scale is a declaration, not inferred ISO decimals or a converter. Currency, scale, epoch and resource are bound in authorization identity; currency/scale/resource are also bound in immutable source identity. A company/currency cannot mix registered scales. Budgets/caps remain positive/nonnegative safe integers, totals use BigInt and excess caps fail closed. Future trusted ingestion must verify actual account currency, provider unit conversion and cap units; falsely labeled integers cannot be detected here.

Every new claim atomically installs a permanent resource fence, independent of UTC day, cooldown, process lifetime, source/approval expiry and outcome. Exact Google budgets fence across campaigns within company/provider/account. A null Google binding quarantines that account against both known and unknown resource requests; Meta uses its campaign binding. Existing campaign/day/cooldown restrictions and count/delta ledgers remain in place. Unknown, timeout, submitted and even provider-confirmed claims do **not** release fences or quota. There is deliberately no release API until authoritative reconciliation and terminal release semantics are defined. This conservative restriction can block subsequent legitimate changes indefinitely.

Trusted server code must explicitly initialize company control with `setExecutionControl(company, null, enabled)`, returning epoch 0. Every subsequent kill/re-enable uses expected-epoch compare-and-swap and increments epoch; old requests remain stale after re-enable. `revokeExecution(approvalId)` independently persists revocation even after authorization consumption; the original approved-only `revokeAuthorization` behavior remains compatible. Neither operation refunds counters or reservations.

`admitSubmission(request)` checks consumed claim identity, current source/policy, epoch, kill state, independent revocation and expiry inside a short local transaction and durably records a one-shot submission. Existing submission or outcome prevents another admission. Commit completes **before** the caller performs I/O; no network callback or transaction spans I/O. A crash after admission remains uncertain and cannot retry. Revocation committed before admission blocks it; revocation after admission cannot cancel an admitted/in-flight call. Future canonical executor must serialize its local dispatch boundary with control changes and define this residual race explicitly. Helpers alone cannot prove provider dispatch ordering or cancel provider work. `already_claimed` never grants dispatch permission.

### Offline v1 migration, main-owned publication

Constructor accepts only the exact v2 schema (tables/indexes/triggers) and version marker. An exact existing v1 returns `EXECUTION_COORDINATOR_MIGRATION_REQUIRED` without changing it; partial/foreign schemas fail closed without repair. No automatic reset, truncation, downgrade or authority import exists.

`migrateCoordinatorV1Offline(absolutePath)` in `lib/automation/execution-coordinator-migration.ts` requires all users of that file stopped, rollback/delete journal mode, and no WAL/SHM/journal sidecars. It holds a source read lock, creates an exclusive uniquely named `.v1-backup-<uuid>`, restores that backup to a separate temporary file, compares exact schema and all legacy rows, and creates a separate `.v2-candidate-<uuid>`. It applies additive tables in a transaction, verifies every legacy table unchanged plus integrity/foreign keys, and quarantines **all** historical claim accounts because v1 resource/scale/epoch bindings are unknown. No historical authorization is upgraded or reapproved. Same-day legacy monetary usage lacking explicit binding blocks new reservations rather than being counted with guessed units. New control initialization does not unblock old account fences.

The source is never replaced. Main must validate the candidate offline, preserve the unique backup, arrange permissions/durability for the target filesystem, and publish the candidate only while executors remain stopped. A failed candidate/backup is retained for inspection and is never automatically published. Rollback means retaining disabled operation and the verified backup; never replay old authorizations or silently downgrade a file with v2 activity. The helper cannot establish that external processes are stopped and is not an online migration protocol.

Admission gate remaining: trusted authenticated approval/decision verification; collector ownership of exact resource and actual monetary units; authoritative policy/source/control/revocation ingestion; approved business caps; canonical executor integration and dispatch serialization; provider receipt/reconciliation semantics; shared runtime/storage validation. Legacy write surfaces remain outside these guarantees. UTC accounting is unchanged; no UTC+7/MCP claim merge was attempted. Tests use temporary SQLite files and actual OS processes with outbound sockets/fetch forbidden; no production data, provider access, build, service, deployment or publication is part of this change.

## Milestone 1B: bounded executor contract (disabled fixture groundwork)

`bounded-execution.ts` composes the actual coordinator APIs without changing them.
It is an internal Node/server module, with no production import, route, job,
Google setter integration or stored-approval ingestion. The caller must obtain a
coordinator-bound request already registered by a trusted authenticated server
path. No client approval flag or client current-state object establishes authority.
The collector dependency must independently establish company/account ownership,
exact resource, currency/scale, exclusive budget references and fresh money values.
The existing floating-point Google state/setter APIs are not qualified adapters.
`convertBudgetUnits` uses exact integer arithmetic and rejects fractional or unsafe
results; it does not infer currency decimals or repair mislabeled upstream units.

Order: bounded independent read → binding/before-money fingerprint check → actual
`reserveAndClaim` authority/identity/policy/source/control checks → one-shot
`admitSubmission` → one injected submit → bounded independent readback → immutable
unknown/timeout outcome append. `already_claimed` never reaches admission or submit.
Admission commit is the durable dispatch boundary; synchronous invocation follows
without an intervening await. Revocation before admission blocks dispatch. A revoke
after admission cannot cancel admitted/in-flight work, including a concurrent
process revoke between commit and transport. This residual race is explicit.

The adapter dependency declares `single-attempt-no-retry-v1`: implementation owners
must independently qualify SDK, proxy and transport retry behavior. It is not an
execution permission or request retry flag. No real SDK is qualified here. Deadlines
bound waiting, not remote execution or synchronous event-loop blocking. Abort is
advisory; rejected/late submit promises have no executor continuation that appends
another outcome, releases quota or dispatches again. Each read and submit gets its
own 1–30,000ms deadline. Readback runs even after a submit timeout and never retries
submission. Adapters must not perform their own local outcome writes.

All submitted results remain `needs_reconciliation`, including returned responses
and desired readback equality. No receipt verifier exists, so this module never
writes `provider_confirmed`. Equality cannot attribute a historical unknown to
this attempt. Audit append failure returns `audit: uncertain`; durable admission,
reservation and permanent fence remain. Admission failure after claiming also
retains the claim/fence and propagates denial. No retry/release API is introduced.
A pre-read failure/mismatch denies before reservation; a duplicate whose budget
has since changed can deny that pre-read rather than return `already_claimed`.

Fixtures use temporary native SQLite databases, fake adapters and forbidden
fetch/socket networking. Fixture ingestion and successful injected submission do
not establish production approval or complete a canary. Remaining main-owned work:
trusted human approval/decision ingestion and synchronized policy/source/epoch/
revocation authority; common writer integration and external-writer coordination;
provider retry/runtime qualification and authoritative receipt reconciliation;
shared storage/runtime validation and exact business-approved monetary limits.
`executeStoredApproval` stays guarded, evaluator execution remains false, and
scheduled shadow behavior stays unchanged. No live target, provider access,
migration publication, build, service restart or deployment is authorized here.

Local verification: `npx vitest run tests/bounded-execution.test.ts tests/execution-coordinator.test.ts tests/approval-store.test.ts` passed 63 tests in 3 files, including 18 executor tests. Scoped ESLint and `git diff --check` passed. All provider interactions were injected fixtures; these results are disabled-code evidence only.

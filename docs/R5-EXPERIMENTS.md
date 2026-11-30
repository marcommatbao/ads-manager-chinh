# R5 — observational experiments registry

Implemented original, independent code. This is a small manual registry linked to existing reviewed AdsCommand creative briefs, not a campaign experimentation engine. No third-party implementation was copied.

## Use

Open Creative → Brief, generate or select a saved brief, save changes and record its internal review. The registry on that same page supports:

1. Register a scoped hypothesis bound to company, brief ID, exact revision and content hash. Supply objective, primary metric/unit IDs, declared design, manually reported baseline value/sample/range/reference, minimum sample/window, stopping criteria and known confounders. No fabricated baseline or automatic defaults.
2. Read the full stored hypothesis and explicitly accept that exact hypothesis. Acceptance is an authenticated internal acknowledgement, not a statistical or platform approval.
3. Enter a manual observation with aggregate reference, range, metric/unit, value/sample, comparability attestation, confounders and whether stopping criteria were reached. New observations append revisions; previous observations remain in history.
4. Review current outcome, caveats and retained revision/actor history. Reload after conflicts. Viewer roles can read but cannot write. Loading, empty, error, forbidden and partial/stale brief states are explicit.

Changes to a brief invalidate further writes against hypotheses attached to its older revision, while history remains readable. Create a new hypothesis after reviewing the new brief revision; hypothesis specification editing is intentionally not offered.

## API and storage

`GET /api/experiments?company=<company>&briefId=<id>` returns scoped records with immutable history and a `partial` indicator for old brief references. `POST /api/experiments` accepts strict `create`, `accept` or `observe` bodies. Update requests require ID, company, expected revision and hypothesis hash. Session identity supplies the actor; client actor/session fields are rejected. No client storage paths, arbitrary JSON blobs or provider calls are accepted.

Authentication and company/role checks precede brief or registry access. Actual body stream consumption is capped at 12,000 bytes. Text fields are bounded and references are identifiers rather than raw source payloads. No session credentials, names, email, raw prompts, provider payloads or secrets are collected automatically. Users must enter only aggregate business statements/reference IDs, not PII or pasted prompts; semantic prevention of sensitive text is not guaranteed by schema validation.

Production path is fixed at `data/experiments/registry.sqlite`; only the internal store constructor accepts another path for temporary tests. Uses existing `node:sqlite` approach: WAL, FULL synchronous mode, busy timeout, `BEGIN IMMEDIATE`, primary key `(id,revision)`, append-only application behavior, JSON schema and SHA-256 integrity validation, contiguous revision/history checks. Hashes detect accidental corruption, not privileged database tampering. Malformed storage fails closed; there is no silent reset. Back up the SQLite database with WAL-consistent tooling. Evidence is retained without automatic pruning; capacity is 10,000 total revisions and 100 revisions per experiment. At capacity new writes fail instead of deleting history. Retention expiry/deletion and administrative recovery are deferred; no indefinite unbounded growth.

## Interpretation

Every baseline and observation in this slice is `user_reported`, never provider authoritative. Randomization assignment is always `unverified` regardless of declared design, and `causalClaim` is always false. No uplift estimate or automated decision is computed.

Outcome remains `inconclusive` without acceptance of the exact hypothesis, an observation, attested comparable source/population/measurement, matching metric and unit, minimum sample in both periods, sufficient equal-duration nonoverlapping windows in chronological order ending no later than today, no recorded confounders and no reported stopping trigger. Passing these checks yields only `descriptive_only`: a summary of user assertions, not validated provider evidence or a causal result. Stopping criteria are manually evaluated; the registry never pauses an ad.

## Boundaries and remaining risks

- No publish, pause, budget mutation, provider fetch, scheduling, campaign assignment, charts or causal inference. No jobs/reports/notifications/R4 or discovery integration.
- SQLite serializes registry writes across processes on one shared local filesystem. Separate hosts with separate files are not supported.
- The existing brief store uses a process-local promise lock. The API reuses its exact key, preventing same-process brief edit/review races. Brief JSON and SQLite do not share a cross-process transaction. A different process can change a brief after validation; the registry retains the exact reviewed revision/hash and subsequent writes revalidate current state. Strict cross-process atomicity with brief edits requires a main-owned brief store change and is deferred within the assigned file boundaries.
- No raw session identifier/token is retained; audit provenance is opaque session user ID plus `actorSource=authenticated_session` and timestamp. Distinct logins of the same user are not separately identifiable.
- No automatic claim that an absent confounder means none exists. Manual source comparability and stopping acknowledgement can be wrong. No statistical significance or power analysis.
- Registry payload/schema version migration, pagination and independently validated source comparability are deferred. Capacity is intentionally small.

## Verification handoff

Added `tests/experiment-registry-store.test.ts` , `tests/experiment-registry-route.test.ts` and `tests/experiment-registry-flow.test.ts`: scoped denial before source/store, foreign brief, unreviewed brief, edit-after-review conflict, exact acceptance, optimistic race across native processes, cold restart, retained history, SQLite/schema corruption, strict inputs/body cap, capacity, confounders, inconclusive results and absence of mutation fields.

Worker did not run verification and ended with `codex_turn_failed` after writing artifacts. Main retained/reviewed them, added registered-company denial and scope-remount effect handling, and ran actual route/store + UI suites: **16 PASS/0 failed** at that checkpoint. Later full regression and browser outcomes belong in the implementation log; no fixture result establishes runtime/source correctness. Cross-process brief limitation remains. No deploy, commit, push, install or external API operation was performed.

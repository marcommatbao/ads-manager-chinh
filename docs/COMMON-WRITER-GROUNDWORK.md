# Google common writer boundary: durable enrollment milestone

Runtime enrollment now uses the canonical coordinator, not an env/client boolean
or JSON account list. This change enrolls **no live accounts**, publishes nothing,
and enables no job/HTTP executor. Human control epoch initialization alone does
not enroll any account. Human approval/kill authorization is unchanged.

## Authority and deployment policy

Canonical ledger: `path.join(process.cwd(), 'data/automation-execution.sqlite')`.
External domain marker: `path.join(process.cwd(), 'operations/google-budget-domain.marker')`.
The marker is a single UUID plus newline, matched by the immutable singleton in
`enrollment_domain`. It is setup attestation, not a second writable account
registry. Append-only `google_budget_enrollments` binds each exact normalized
Google account to one company with an existing coordinator control, operator,
and timestamp. Disabled controls do not disable SDK protection. There is no
unenroll API/helper. Only an explicitly authorized offline human operator chooses
accounts; historical intents, epochs, fences and environment IDs grant no scope.

**Compatibility policy, requiring main review before activation:** when neither canonical path
exists and this process has never observed either, legacy amount behavior remains
unchanged. This avoids default activation across unconfigured installations.
It is NOT proof of first use or proof of unenrollment. A valid marker/ledger pair
is required to prove that an account is unenrolled within a protected domain.
Any existing ledger (including an old schema) or marker registers the domain for
that process; an incomplete, corrupt, inaccessible, symlinked or incompatible pair
blocks all guarded amount updates. An observed domain stays latched in process,
so deleting both files cannot disable protection in that process.

**External attestation limitation:** loss of both paths before a fresh process
starts is indistinguishable from an unconfigured installation under this policy.
Production main must persist the marker independently of the data volume, with
operator-owned permissions, and make its presence a deployment admission check
for every replica/restart. Neither repository code nor same-host marker alone
can guarantee survival of loss of both authorities. Do not describe both-absent
as safe. Do not activate accounts until main verifies this deployment invariant.
The marker location is a defined path, not a claim about actual production mounts.
Main must independently verify the runtime cwd and shared ledger/marker storage;
no runtime mount was inferred or inspected here.

## Offline preparation and publication (main only)

All coordinator users and SDK writers must be stopped for preparation and paired
publication. No import, read, factory construction or app start initializes or
migrates a file. Existing v1/v2 ledgers require the already-existing explicit
coordinator migrations first; this candidate accepts only exact human schema or
exact enrollment schema. Never reset history to get a migration to pass.

Safe candidate command, using the installed Node 22 and no downloaded package:

```sh
node --experimental-strip-types scripts/prepare-budget-enrollment.mjs \
  /absolute/reviewed/app-root 'authorized-operator-reference' COMPANY:NORMALIZED_ACCOUNT
```

Use only owner-authorized exact account/company pairs; no pilot IDs are built in.
`data/` and `operations/` must already be provisioned as real directories. The
command produces `needs_main_action`, unique candidate ledger/marker paths and
an original backup when a source exists. It never publishes to canonical paths.
For explicitly reviewed first provisioning with no source, it creates candidate
controls at epoch 0 **disabled** for the exact requested companies. On an existing
ledger, controls must already exist; no existing epoch/enabled value is altered.
No control, fence, submission, reservation, authorization or history is reset.
Repeated same-company enrollment is idempotent; cross-company rebinding fails.
Existing protected domains must retain their original marker/identity.

Preparation holds a source read transaction, rejects WAL/SHM/journal inputs,
checks exact schema/quick-check, copies an exclusive backup, restores it to a
separate file and compares every original table/row. It then makes an additive
candidate from that backup, checks foreign keys/integrity, and commits candidate
changes only. Failed candidates/backups remain for inspection; restore-check
files are removed. Do not run competing operators or filesystem replacements.

Main must inspect backups/candidates and authorized pairs, independently test,
then publish and durably sync both files and their parent directories **while all users remain stopped**. Confirm
read-only runtime checks in every replica before resuming. First publication
must establish the external marker before any runtime can write; partial
publication denies amount writes. Keep backup and marker together for recovery.
For rollback, preserve the original protected marker/domain and all enrollment
rows: restoring a pre-enrollment ledger while retaining the marker denies amount
writes and requires repair. Removing the marker or reverting guard code is not
a qualified rollback. Reconciliation-qualified unenrollment is a later milestone.

## Synchronous runtime coverage

`lib/google-ads-client.ts`: `getGoogleAdsCustomer` direct/gateway and
`gatewayGoogleCustomer`; `lib/google-client.ts`: cached direct `getCustomer`
and gateway delegation. Factory signatures expose no enrollment/bypass argument.
The existing trusted predicate seam remains for offline boundary tests only.

Before forwarding `campaignBudgets.update` or `mutateResources` amount changes,
the guard synchronously checks the normalized bound account AND resource account.
Enrolled accounts always deny, including inverse/undo and validate-only calls.
It detects amount presence/zero, camel/snake masks, nested operations, mask-only
clears and mixed batches. Exact enrollment table constraints and immutable
triggers are schema-verified; account lookup uses the account primary key and
requires its exact company control. Enrollment is account-global: submitting an
enrolled account through another company/customer never grants an exception.
No extra company mapping, provider lookup or credential load is introduced.

Each check opens a fresh read-only SQLite connection with query-only enabled,
validates exact schema/domain/version, queries exact account membership and
rechecks path/marker availability before SDK invocation. No forever membership
cache or old open inode survives across calls. Missing marker with existing DB,
renamed/lost DB with surviving marker, incompatible schema and corruption deny.
Filesystem component symlinks/path errors deny. As with other cooperative local
file protocols, an adversarial concurrent filesystem replacement is outside the
offline operator contract; this is not an OS sandbox.
Reads, status-only updates and creation never consult enrollment storage and keep
existing behavior, even during authority failure. No runtime migration, counter
or fence mutation occurs. Exact schema validation inspects SQLite metadata and
uses an in-memory expected schema, not a scan of execution history per field.

## Verification and limits

`tests/budget-enrollment.test.ts` uses temporary real SQLite files and mocked SDK
transports with the actual default factory guard across direct/gateway and both
factories. It covers candidate/backup/restore preservation, append-only and exact
company/account binding, old schema, corrupt/missing marker/ledger, rename/loss,
symlinks, cached-client rechecks, read-only byte preservation, independent OS
processes and restart loss detection. Existing common-writer/coordinator/human
approval tests remain relevant. No live env, data, credentials, provider call,
build/start/deploy, commit or push is needed for these checks.

Unqualified: raw `googleAdsApi().Customer`, deprecated raw default export, direct
SDK constructors, other transports/hooks, external Google UI/scripts/apps,
budget creation/reassignment and total/lifetime semantics. This cooperative
factory boundary does not guarantee all writes globally. No fence release,
policy UI, legacy-route authorization change or real transport was activated.

Remaining two milestones:

1. Reconciliation and shared-runtime qualification: preserve unresolved fences,
   prove deployment attestation/shared storage and recovery semantics, qualify
   exact single-attempt transport and review routing coverage.
2. Main-owned canary: independently verify tests/build/publication and specify
   exact authorized live account/resource/amount scope before any provider write.
   This milestone supplies no live canary authorization or completion claim.

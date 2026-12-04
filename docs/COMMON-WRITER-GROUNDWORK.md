# Google common writer boundary groundwork

Baseline: `f121851`. Offline groundwork only. **Runtime enrollment is disabled.**
No account has been enrolled by this change; existing production scope behavior
is unchanged. This does not close common-writer qualification, reconciliation,
shared runtime qualification, or live canary. No legacy call is approved.

## IN: guarded factory surfaces, tested offline

`lib/google-ads-client.ts`: `getGoogleAdsCustomer` (direct and gateway) and
`gatewayGoogleCustomer`; `lib/google-client.ts`: cached direct `getCustomer`
and its gateway delegation. Both use `lib/google/budget-writer-boundary.ts`.
The factory signatures have no caller-controlled enrollment/bypass argument.

With a trusted server enrollment predicate, `campaignBudgets.update` and
`mutateResources` deny existing budget amount changes for the normalized
customer account OR the account named by the resource. Amount presence
(including zero), camel/snake mask paths, nested campaign budget operations,
mask-only clears and mixed batches are inspected before forwarding any batch.
Forward and inverse are equally denied. Predicate errors propagate closed for
protected writes. No approval identity or amount confers an SDK exception.
Enrolled validate-only amount updates are conservatively denied too; other
validate-only calls preserve the exact original options. Status updates,
resource creation and reads retain their behavior. Reads do not consult a store.

The generic wrapper permits trusted server predicate composition for offline
qualification; production factories supply no predicate and use the deliberately
disabled private default. Tests replace this server composition with synthetic
enrollment. They do not prove production enrollment or lost-ledger behavior.

## Prerequisite before runtime enrollment

The canonical coordinator currently has company execution controls, but no
explicit durable Google account enrollment/lost-ledger protocol. Do not infer
account enrollment from environment IDs, approved intents, fences, or a missing
SQLite file. Do not open/create a database on existing customer reads.

Main must design and offline-provision a canonical, versioned account enrollment
control plus an independently durable deployment/setup marker that distinguishes
never-provisioned from a lost ledger. Its server predicate must recheck exact
normalized account membership at each protected write, fail closed for missing,
unreadable, corrupt or incompatible enrolled authority, and never map corruption
to unenrolled. The marker/control lifecycle, backups, replica shared inode/mount,
and loss/replacement semantics must be verified before replacing the disabled
predicate. Setup must be explicit admin/offline, with no automatic migration or
new HTTP policy endpoint. This task adds no provisioning mechanism or migration.

## OUT: unqualified gaps

- `googleAdsApi().Customer`, the deprecated raw default API export, direct SDK
  constructors, low-level service methods, hooks or other transports that do not
  use the guarded factory methods. This wrapper is a cooperative server code
  boundary, not a sandbox against arbitrary in-process code.
- Budget creation, campaign budget reassignment, total/lifetime budget semantics,
  resource ownership discovery and external writers (Google UI, scripts, other
  apps). Mask detection is deliberately conservative for amount updates; it does
  not establish that a budget is daily or that its campaign binding is current.
- Legacy routes, approval/undo routing, coordinator fence release and
  reconciliation. None were changed. No private REST executor was activated.
- Durable runtime enrollment, shared runtime ledger qualification and live canary.
  Main still needs exact authorized live account/resource/amount scope before
  any live write; earlier broad canary permission supplies no such scope.

## Verification

Synthetic SDK mocks only; no real credentials, stores, provider or network calls.
`tests/google-common-writer.test.ts` exercises actual guarded factory methods
across all four factory modes, including cached customers and account mapping.

Commands: `vitest run tests/google-common-writer.test.ts`,
`tsc --noEmit --incremental false`, targeted ESLint and `git diff --check`.
No build/start/deploy/migration/commit/push. `.claude/` remains untouched.

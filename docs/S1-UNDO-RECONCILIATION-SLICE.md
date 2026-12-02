# S1 internal observation slice — 02 Dec 2026

Update: the follow-on offline Admin API/UI implementation is documented in [S1-UNDO-OBSERVATION-RUNBOOK.md](S1-UNDO-OBSERVATION-RUNBOOK.md). The internal-only/deferred-endpoint descriptions below record the preceding increment. No runtime migration or deployment has been performed.

This increment is an internal typed helper and durable observation seam, not a completed reconciliation feature or S1 acceptance. It exposes no HTTP/MCP/cron entry point and performs no provider reads or mutations. No runtime migration was run.

## Contract

Only Google `dm:` daily-budget inverse proposals with internally consistent approved before/after ownership, company, account, campaign, budget resource, currency, amount and status qualify. The full immutable proposal hash must match the permanent unknown/submitted claim. Invalid or absent evidence fails closed. Observations retain only actor ID, timestamps, revision and a bounded outcome; no names, raw state, errors, secrets or receipts are persisted.

A matching observation means `desired_state_observed`, with `executionProven=false` and `retryAllowed=false`. It does not attribute the state to this request, settle a claim, release quota, amend the historical API result, mark the original undone or approve any inverse. A changed or unverified state also cannot permit replay.

The caller supplies the prior audit revision and read-start timestamp. Recording uses an immediate SQLite transaction, rechecks permanent claim status/hash, and appends one revision. A competing stale read loses without changing a claim. Audit reads are scoped to proposal/key/hash and paged at 100 rows. Retain and reauthorize the original approved proposal; JSON retention may remove it after seven days, in which case a future endpoint must deny rather than reconstruct approval from history.

## Explicit migration gate — main action only

Normal constructors retain v1 without upgrading it; recording/querying observations on v1 fails. An operator can explicitly opt in via `new ProposalClaims(absoluteFile, { migrateObservations: true })` after quiescing writers, taking a consistent SQLite backup, validating its restoration and confirming shared storage. This creates only `proposal_claim_observations` and advances user_version to 2 in the schema-validation transaction. Existing claims, IDs, status, timestamps and daily quota accounting remain unchanged. Unknown/corrupt/custom schemas fail closed.

The previous binary rejects v2. Do not roll back by restoring a pre-observation database or dropping the table: that loses audit evidence. Keep the compatible binary disabled and forward-fix if needed. Migration crash injection, backup/restore and exact runtime/multi-replica acceptance are still main/ops gates.

## Deferred endpoint and integration gates

Before exposing a route, implement and test a current human session (MCP/cron credentials alone must fail), mustChangePassword, Admin/RBAC and current company permissions, actor ownership policy, strict same-origin protections consistent with the actual reverse proxy, bounded body parsing, and safe no-store responses. Read the proposal by ID without treating expiry/use as new apply authority; authenticate before disclosing it or contacting the provider. Recheck authorization and immutable binding after the bounded read and before recording. Never accept expected provider scope or state from the request.

The provider read must use the server's current company/account mapping, have a deadline, and record timeout/failure without raw errors. Late reads cannot append or promote state. A trusted provider receipt/attribution path, independent original-history linkage checks, endpoint security tests and staging acceptance remain unimplemented. This slice has no provider-applied attribution path. No Teams ledger or automatic policy is involved.

## Offline verification

- `npx vitest run tests/mcp-proposal-claims.test.ts tests/mcp-undo-reconciliation.test.ts`: 16 tests passed in isolated temporary stores/mocked cwd. Includes fresh-store restart, durable unknown, preserved quota, no replay, two-connection revision conflict, scoped audit read, malformed binding and ownership drift. No provider integration is tested.
- `npx eslint lib/mcp/proposal-claims.ts lib/mcp/undo-reconciliation.ts tests/mcp-proposal-claims.test.ts tests/mcp-undo-reconciliation.test.ts`: exit 0.
- No build, start, deployment, commit or push. Existing dirty plan/report/DEPLOY changes are preserved.
- Main independent focused recheck: **53 PASS / 0 failed / 0 skipped** across undo observations, claims, budget pilot and MCP registration. Removed hardcoded MBC/MBI helper restriction; current company authorization remains a future endpoint requirement. Main TypeScript and focused lint completed exit0.
- Native drafting worker ended `codex_turn_failed` after artifacts; worker typecheck attempts were incomplete. Main verified independently; no live provider, runtime migration, build or deployment performed for this increment.

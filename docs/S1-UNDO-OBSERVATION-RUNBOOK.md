# S1 bounded Admin observation (offline implementation)

Scope: current-state observation of an existing supported Google dm daily-budget undo proposal with a permanent submitted/unknown claim. No attribution, mutation, replay, settlement, quota release/reset or policy activation. The historical result stays unchanged. Wording in VI/EN is proposed, pending BA review.

`GET /api/settings/claude/undo-observation?proposalId=<exact-id>` inspects only that ID. `POST` accepts exactly `{proposalId, expectedRevision}` (JSON, at most 1024 bytes). Responses are no-store. A current human cookie session must be super_admin, not require password change, have current company access, and own both the proposal and its active write key. MCP/cron bearer authentication is not accepted. Expired/used records may be inspected; missing retained proposal denies. Client-supplied actors/state/scope are rejected. Proxy must preserve actual Host; forwarded-host is ignored, including when standalone normalizes request URL to localhost.

A POST makes one provider read with a 3-second deadline and no retry. Failures/timeouts append sanitized read_failed after current authorization/binding/revision checks. Late completion cannot append. Scope drift during provider read yields scope_unverified; changed server mapping or authority denies append. Concurrent audit changes return 409. Reinspect after conflicts. Provider SDK work may finish after the deadline; it has no ledger continuation. This is not provider cancellation.

## Operator-only v1 migration — needs_main_action

Visiting the route never migrates or provisions a store. An existing valid v1 returns migration_required. Missing/corrupt/unsupported stores fail closed. Do not recreate them.

1. Main/ops identifies the canonical shared SQLite path, source revision and every participating/legacy writer/replica. Do not infer runtime access from this workspace. Stop/quiesce all writers and keep them stopped through backup, migration and acceptance. The CLI assertion cannot prove quiescence.
2. Use the reviewed source checkout and a Node runtime supporting node:sqlite backup. Choose **new absolute** backup and restoration-test paths on protected storage; ensure disk capacity and owner-only parent directory. No secrets/rows are printed.
3. Run offline, replacing each placeholder explicitly:

   `node scripts/migrate-undo-observations.mjs /absolute/claims.sqlite /protected/new-backup.sqlite /protected/new-restore.sqlite --all-writers-stopped`

   No default runtime path exists. The CLI validates exact schema/integrity, creates a SQLite-consistent backup, restores the backup into a separate new file and compares every claim, then migrates in an immediate transaction. It checks claims unchanged before committing. IDs, tokens, status, timestamps and day/quota rows remain intact. Backup files use owner-only permissions. Schema literals come from the accompanying reviewed `lib/mcp/proposal-claims.ts`; keep that source with the CLI.
4. Main reviews backup/restore success and preserved claims, then runs compatible-binary readiness on the exact shared store. All replicas must use v2-compatible code. Keep older binaries stopped: their exact v1 schema validation rejects v2. Confirm permanent claims still prevent replay and no provider write occurred. Retain backup/restoration artifacts under the project's protected retention policy.
5. On any failure preserve all files, keep writers stopped and inspect offline. Do not delete tables, recreate DB, automatically restore a pre-observation backup, or downgrade to the old binary. A pre-observation restore would discard new audit evidence. Forward-fix with compatible code. No destructive rollback is supplied.

## Remaining acceptance gates

Main independent verification: 68 backend/migration/regression tests plus 1 panel test passed; TypeScript and focused lint exit0; production build exit0. Built-artifact browser fixture passed empty state, actual login, missing proposal rejection with observe disabled, anonymous401 and375/768/1280 section no-overflow. Positive provider observation/timeout/revocation/migration paths are covered by mocks/temp SQLite tests, not a live provider browser run. Exact-runtime/shared-replica migration, backup/crash drill, real proxy/session acceptance and BA wording remain gates. No live provider call, production migration or deployment performed; old Coolify stays stopped. Test runtime stopped. Test-owned inactive artifact copies were cleaned after /tmp filled; no real data was deleted.

## Offline verification for this increment

- `npx vitest run tests/mcp-undo-panel.test.tsx tests/mcp-undo-migration.test.ts tests/mcp-undo-observation-route.test.ts tests/mcp-proposal-claims.test.ts tests/mcp-undo-reconciliation.test.ts`: 33 passed, 0 failed (five exact files; no live probes/fixtures discovered).
- Focused ESLint on the service, route, panel, page, proposal modules, VI/EN messages, CLI and three new tests: exit 0.
- Static render test covers labelled exact-ID entry, disabled initial actions and live status. No browser click test was run.

Changed/added for the follow-on increment (pre-existing edits remain preserved):

- `lib/mcp/proposals.ts`: exact-ID inspection accessor, without apply authority.
- `lib/mcp/proposal-claims.ts`: explicit readiness, validated revision lookup, runtime schema check.
- `lib/mcp/undo-observation-service.ts`: authorized bounded read and post-read reauthorization.
- `app/api/settings/claude/undo-observation/route.ts`: strict no-store GET/POST.
- `components/settings/undo-observation-panel.tsx` and `app/(dashboard)/settings/claude/page.tsx`: small super-admin panel.
- `lib/i18n/messages/{vi,en}/settings.ts`: proposed bilingual wording.
- `scripts/migrate-undo-observations.mjs`: offline CLI.
- `tests/mcp-undo-observation-route.test.ts`, `tests/mcp-undo-migration.test.ts`, `tests/mcp-undo-panel.test.tsx`: synthetic security/race/migration/static-render coverage.
- `docs/S1-UNDO-RECONCILIATION-SLICE.md`: follow-on status pointer; this runbook.

The pre-existing observation helper and claims tests were retained. Dirty report, DEPLOY, plan and `.claude` work were not edited.

Final TypeScript verification: `npx tsc --noEmit --incremental false` exited0; main production build and bounded browser fixture completed successfully afterward. Browser does not establish provider-applied attribution or live deployment readiness.

# Integrated budget execution acceptance

Base: `9ba5778`. This milestone integrates a fixture execution, not a live canary.
No mutation route/job is enabled. Existing production approval/read routes remain
blocked for execution. No live migration, provider call, build or deployment was
performed. `.claude/` is preserved.

## One trace and its evidence

`tests/integrated-budget.test.ts` calls the real human approval POST using a signed
fixture cookie, active member records and exact Origin/Host. The actual Google
customer factory is used: only SDK SELECT payloads and credential configuration
are fixtures. The exact collector reads account currency, integer micros, budget
resource and exclusive campaign references. The handler persists the canonical
request/hash and revalidates the same subject's current rights under the writer
lock immediately before registering authority.

The temporary canonical SQLite/marker pair is prepared by the real offline
enrollment candidate tool. The composition resolves only registered ID + exact
approved hash, verifies canonical DB path, company/account enrollment, control,
epoch, policy/source registration, approver and signed-session hash. It prepares
the adapter before reservation, independently rereads the exact source fingerprint,
then rechecks current member/session rights after provider I/O and inside the
admission writer lock immediately before admission. The handle's inode is checked again after asynchronous work.
No arbitrary request object reaches execution through this composition.

Actual coordinator reserve/claim and one-shot admission precede the actual REST
transport's native fetch to an ephemeral loopback server. The fixture counts and
checks the one request's resource and exact amountMicros string. An independent
collector readback sees the desired value. The immutable outcome remains unknown,
with `needs_reconciliation`; human observation is appended through real
reconciliation and cannot release submitted work. Claims, delta reservations,
resource fences and historical events remain intact. Readback equality and a
returned REST response do not establish independent attribution.

The same combined modules cover revocation/session invalidation/kill after read,
and again after durable reservation before admission; changed source, currency,
resource, wrong approved hash, invalid scale, missing marker/old schema; 503,
timeout and disconnect with exactly one received request; restart after claim
without submit; unchanged quotas/fences and immutable audit/reconciliation. The
successful trace also calls the real customer factory's legacy amount update and
proves it is denied before the SDK update callback. It does not substitute a
standalone guard or mock coordinator methods.

## Server capability and readiness

`openIntegratedBudgetComposition()` is the production server composition entry.
Its readiness inspects real local prerequisites and returns their specific error
code plus missing runtime evidence-source names. Its dispatch returns
`integration_blocked` before acquiring credentials when qualifications are absent.
There is no caller boolean, environment override, force string, arbitrary endpoint
or arbitrary auth accepted by production composition. Existing routes do not
invoke dispatch.

The private pipeline is exercised through `testOnlyIntegratedBudgetComposition`,
which requires the existing `NODE_ENV=test` guard. Tests install the existing
loopback-only transport seam. Fixture readiness is explicitly `fixture_ready`,
never production execution permission; `executionAllowed` remains false in every
readiness response. A future runtime evidence verifier must install a private
capability issuer at the production factory boundary, reusing the tested pipeline.
Removing blockers or passing `true` is not qualification. This milestone supplies
no runtime evidence issuer, so production dispatch cannot execute.

Remaining runtime evidence sources are specifically:

| Blocker | Required independent evidence before a runtime capability exists |
| --- | --- |
| `canonical_mount_shared_across_all_writers_unqualified` | Inventory every process/replica/writer; prove the canonical ledger and marker are the same durable mount/domain, preserve rollback journal semantics and permissions, qualify replacement/restore and stop old processes. Local path/inode checks alone do not prove shared storage. |
| `runtime_rest_proxy_single_attempt_unqualified` | Qualify the installed Node fetch, network/proxy/gateway path, token preparation and independent collector against the actual target; prove no retries/replay/redirect/auth refresh in mutation dispatch. The REST implementation already exists and is exercised locally; runtime path evidence is absent. |
| `outside_writer_exclusion_unqualified` | Inventory SDK factories, raw clients, REST, scripts, cron, other apps and human/provider-console writers; prove enrolled SDK denial and coordinate/disable every outside amount writer during the bounded canary. A marker cannot fence provider-console changes. |
| `exact_business_canary_scope_not_supplied` | Supply all target and limit fields below, with accountable approval. No historical amount is reused. |

Independent receipt verification/reconciliation remains a separate runtime gate.
Do not report submitted reconciliation complete, retry, refund quota, undo or
release a fence from fixture/human assertions or budget equality. Admission is
committed before transport; crash after admission may mean no send or an unknown
send. A revoke committed after admission cannot cancel an admitted/in-flight call.

## Exact business contract — MUST be supplied before live

No live target or amount is supplied in this milestone. Main/operator must record
company, normalized Google account ID, campaign ID, exclusive DAILY budget
resource, expected current budget, proposed budget, exact currency and
`moneyScale=1000000` (all monetary fields are integer Google micros); absolute
per-run and per-UTC-day delta caps; per-run and per-UTC-day mutation counts;
cooldown hours; one explicit run identity; validity window/expiry; current policy
revision and kill epoch; accountable human subject and exact approval ID/hash;
allowed canary time window, stop condition, readback deadline, owner and incident
handling. Explicitly decide the UTC accounting boundary. There are no monetary
defaults, including no old 285k budget default. Stop if any field is absent or
changes; prepare and approve a new canonical request rather than editing one.

## Main-owned publication and runtime preparation

1. Review the diff and rerun tests/typecheck/build in the authorized environment.
   Build/publish and runtime operations remain main-owned and were not performed.
2. Identify the canonical mount, exact account/company control pair and existing
   history/schema. Stop all users before offline preparation; preserve originals.
3. Use the existing offline migration/enrollment candidate tools only after
   inspecting the actual source schema. Preserve backup, restore verification,
   claims, submissions, outcomes, controls and fences. Prepare reconciliation
   migration separately if absent. Never reset/delete a live ledger or volume.
4. Review and publish the matched database/marker candidate pair with every writer
   stopped; verify domain, exact enrollment, controls and rollback procedure before
   restarting. Publishing one file alone must remain blocked. No live candidate
   or file has been created by these tests.
5. Qualify the runtime evidence sources above and implement the trusted verifier
   that issues the private composition capability. Do not create a live mutation
   route/job until these checks, receipt policy and the exact business contract
   are accepted. Main currently lacks Vibe project/session access; this work does
   not manufacture access or treat fixture approval as runtime qualification.

## Verification

- Full suite: `npm test` — **1,628 passed**, 71 skipped; 159 passing files,
  71 skipped files. The first run exposed four stale mock failures in the MCP
  diagnostic test; preserving the real Google reader fixed those tests.
- Final integrated fixture: `npx vitest run tests/integrated-budget.test.ts` —
  **19 passed**, including the method-rebinding gate bypass rejection.
- Focused six-module suite: human approval, Google transport, enrollment,
  executor, coordinator and integrated fixture — **148 passed**.
- `npx tsc --noEmit --incremental false` passes.
- Scoped ESLint and `git diff --check` pass.

Loopback servers and temporary databases are closed/removed in test cleanup.
No Google credentials or provider network are used by the integrated fixture.
Build/publish/runtime qualification are deliberately not claimed.

## Admin read-only readiness inspection (2026-12-07)

Settings → Automation now offers a click-only Admin inspection through
`POST /api/automation/execution-readiness` with an empty JSON object. The current
signed cookie is resolved against fresh members before and after inspection.
The generic composition readiness uses a fixed canonical read-only probe, not
an execution coordinator connection: missing files are never provisioned;
symlinks, SQLite WAL headers and journal/SHM/WAL sidecars are rejected before
opening SQLite. Only declared enrollment schemas and domain/version metadata
are checked. No account, control, intent, provider credential or budget is read
by this probe. Diagnostics contain only bounded status enums and the four
missing evidence-source codes; no paths, subjects or stored values are returned.
An available marker and compatible local schema do not verify account enrollment,
shared mounts, writer coverage, live transport, or independent receipts.

Every response keeps `executionAllowed=false`. Offline test success is separate
from unverified live conditions. VI/EN UI wording is proposed pending BA review.
This surface creates no authority issuer or mutation route. The old shadow window
ended December 5 and is not reactivated. Main must still supply and qualify the
four evidence sources, exact business contract and independent receipt policy
above, then perform authorized build/publication/runtime preparation separately.

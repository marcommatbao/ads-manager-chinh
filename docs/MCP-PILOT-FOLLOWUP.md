# MCP follow-up after completed Meta pilot

Scope: local source changes only. No real provider calls, writes, repeated pause, installs, server, tests, build, typecheck, commit, push or deployment performed in this task. Tests below are authored, **not executed**; main must run them. No upstream tool implementation copied.

The completed deployed-connector pilot remains user-reported pause/undo with independently observed final ACTIVE state as documented in PILOT-AUTHORIZATION.md. These changes do not qualify the new R4 runtime/adapter path, remove release gates or establish Google write readiness.

## Read contracts

- `get_write_readiness`: authenticated MCP context; current global write switch, key mode, role, allowed companies, edit/budget permissions, per-key VN-day limit/usage/remaining and check time. Reads settings/count on each call. No key identifier/hash/token, email, user profile, credential or configuration dump. `eligibleNow` is a local gate observation, not a provider probe or future-apply guarantee. Existing apply gates remain in place. Usage inherits the existing bounded audit ledger's accounting limitations.
- `get_entity_state`: strict numeric IDs (5–25 digits); required accessible company checked before provider/resolver calls. Meta campaign/adset/ad and Google campaign/adgroup only; optional expected direct `parent_id` must match. No raw query, arbitrary endpoint, pagination, untrusted URL or retry. Read tools append normal MCP audit metadata but do not save proposals or call mutation/validate-only methods.
- Google uses one fixed SELECT with exact numeric ID and LIMIT 1, requesting actual customer ID/currency and parent campaign for adgroup. Customer must match configured company customer. Status retains provider string/numeric enum rather than inventing a mapping. Missing identity/account/parent fails closed.
- Meta uses the existing authorized node resolver first; after authorization a single fixed GET reads explicit account/status/parent fields and checks identity, entity shape, resolver campaign and optional expected parent. Existing resolver can itself issue up to two bounded node GETs. Detail GET has a 15-second timeout. Company derives from the existing provider campaign-name resolver, **not independent proof of company/account ownership**. The returned actual `account_id` is an independent provider field, not a claim that a tenant account registry was verified. Currency is null because no account endpoint is queried. No raw name/payload is returned. Provider credentials stay server-side.

Meta ad-set status proposals additionally include account ID, parent/campaign ID, source, read time and binding limitation after an authorized state read. Existing proposal fields and apply contract are preserved. These observations are not atomic locks and do not strengthen the legacy write path into R4 qualification. This adds reads to proposal creation; it does not retry a mutation.

## Throttling

New state reads return MCP `isError` text containing a JSON object with `code: rate_limit`, sanitized provider code (613 when available) and `retryAfterSeconds`. Explicit numeric timing or Retry-After dates from the provider are respected. Unknown timing is null; neither 30 nor the pilot's 35-second wait is inferred. Legacy write-tool error forwarding recognizes the same rate-limit structure without retrying writes. Existing legacy Meta mutation/resolver wrappers can discard structured provider headers/codes; only a retained #613 message can then be recognized and timing remains unknown. This task does not modify those shared modules or the separate transport's existing local 60/min throttle.

## Main validation required

Authored `tests/mcp-pilot-contract.test.ts`: actual SDK registration/list/call/schema; readiness switch drift and read-key/viewer restrictions; foreign company denial before provider; resolver foreign company, parent mismatch, Google actual customer binding; payload secret exclusion; #613 unknown/provider timing; mutation/proposal spies. It mounts actual read registration in an SDK server.

Authored `tests/mcp-pilot-route.test.ts`: actual HTTP route, transport and buildMcpServer read registration; mocked authentication/provider dependencies and excluded write/launch registration for read isolation; authentication denial, served schema, readiness and invalid-ID failure. No claim of end-to-end production auth/provider validation.

Authored `tests/mcp-pilot-summary.test.ts`: real write-tool registration callback with mocked provider/proposal persistence, additive status summary fields and denial before validation/proposal saving when authorized detail read fails.

Worker ended with `codex_turn_failed` after writing source/tests/docs. Main retained and reviewed artifacts: focused three-file suite **13 PASS/0 failed/0 skipped**; after durable-claim handler integration and actual apply-callback regression, focused combined suite **24 PASS/0 failed**. Focused ESLint exit0, TypeScript exit0/log empty. MCP server instructions now direct status reads to the read tools and forbid replay/guessed retry delays for uncertain outcomes. Full regression/build gates are tracked separately in implementation log. These local results do not establish live connector availability or runtime/provider qualification.

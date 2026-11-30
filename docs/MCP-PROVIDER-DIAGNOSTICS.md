# MCP provider read diagnostics

`get_entity_state` returns fixed diagnostic JSON when provider reads fail.
OAuth `invalid_client` and `invalid_grant` are separate categories; neither
proves which secret, grant property or configuration value is wrong.
Structured HTTP 403, gRPC 7, `PERMISSION_DENIED` and Google Ads
`USER_PERMISSION_DENIED` map to `permission_denied`. Other failures and
conflicting OAuth categories map to `unknown`.

Each category has a fixed `actionHint` and null `retryAfterSeconds`. Only
allowlisted structured error fields are inspected, including SDK
`response.data.error` and error lists. Request/query/configuration payloads
and free-form Google provider messages are not classification inputs or
returned diagnostics. Raw credentials, client IDs and email are not returned.
No retry, mutation, provider call or credential change is added.

Existing Meta 613/rate-limit handling retains its fixed message and structured
retry-after timing, including null when timing is unknown.

Synthetic coverage lives in `tests/mcp-provider-errors.test.ts`. Worker handoff ended `codex_turn_failed` after the source/test artifacts; main reviewed and ran provider-error + MCP pilot/claim suites **42 PASS/0 failed/0 skipped**, focused lint exit0. Typecheck/full regression/build results are recorded separately in implementation log. Google status normalization is unchanged.

Runtime qualification remains pending: user reported a manual Vibe redeploy,
health 200 and new routes 401, but the exact deployed commit is unknown.
This source patch does not establish a deployed runtime fix.

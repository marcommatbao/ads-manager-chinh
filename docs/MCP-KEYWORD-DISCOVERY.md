# Search keyword discovery MCP bridge

`discover_search_keywords` accepts the existing strict discovery schema (company,
campaignId, targetId, from, to, seeds) plus optional integer `limit` (1–50,
default 50). Original seed, ID and date validation is preserved. It reads Google
Ads evidence and creates a local discovery session, so `readOnlyHint` is false.
It makes no Ads changes and grants no approval. A read-mode MCP key may create
analysis only if its existing user's company and Search module permissions allow.

`get_keyword_discovery_session` accepts company, id, optional positive revision,
and optional limit. It authorizes company/module access before session binding
and current provider-access verification. Its `readOnlyHint` is true.

Both tools return at most 50 candidates with source provenance/status/read times,
context/date range, session ID/revision/expiry/staleness, counts and truncation.
Unavailable metrics remain null. Capabilities always declare `apply: false`.
Responses explicitly project public fields; binding digests, actors, selection,
credentials and raw exceptions are excluded. Known safe discovery errors retain
fixed codes; other failures return `providerReadError`.

There are no selection, apply, raw GAQL or Ads mutation tools in this bridge.
Existing write authorization is unchanged. Session IO is mocked in the SDK
contract tests; company and discovery access checks remain real. Main ran the
focused discovery/connector/error suite: **49 PASS/0 failed**, TypeScript exit0,
focused ESLint exit0. Full regression/build results are separate gates. This
does not establish live Planner success; earlier user-supplied connector results
verify campaign/adgroup reads and local readiness only. Archived evidence is
explicitly marked and remains apply:false; safe quota/store errors retain fixed codes.

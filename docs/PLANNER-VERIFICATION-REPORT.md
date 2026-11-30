# Planner read-only verification — execution evidence

Date: 2026-11-30. Target only `https://adscommand-chinh.vibe.tinhgon.xyz/api/mcp`. No Ads mutation, proposal, credential change or live discovery session created by this session.

## Live endpoint gate

- `/api/health`: HTTP200, observed startedAt `2026-11-30T04:31:00.604Z`. Health does not expose code revision.
- OAuth protected resource HTTP200: exact resource `https://adscommand-chinh.vibe.tinhgon.xyz/api/mcp`, authorization server same host.
- Authorization-server metadata HTTP200: same issuer/authorize/token origin. No endpoint mismatch established from public metadata; client configured resource still requires authenticated comparison.
- Unauthenticated raw tools/list: HTTP401, WWW-Authenticate present. Authentication boundary works; this says nothing about authenticated tool count.
- Current session tools: ADS/discover_search_keywords not supplied. Vibe management list_projects with empty filter returns0. Cannot retrieve live deployment SHA or authenticated tools/list with current service access. No token/cookie extraction, auth bypass or alternative-host substitution attempted.

## Source gate

- Local/source main baseline `e1445e4b16a064fe7bf870bd57c8e684ab0846dd` verified previously; exact deployed ref remains UNKNOWN.
- Registration unconditional: 15 read +6 write +3 launch +2 discovery =26 unique tool names. User reports24 after refresh, missing both discovery. This is compatible with older artifact but not proof of cache/source root cause.
- Main executed full HTTP registration regression with actual route/server/all4 registrars: **2 PASS**, exact26 unique tools for read/viewer and write/admin, two discovery schema/annotations correct, unauth401 before registration. Provider/session/proposal/mutation boundaries mocked with fail-fast zero-call assertions. Combined registration+discovery+Planner fixture suite **21 PASS/0 failed**. Source gate PASS; live deployment/authenticated list gate remains BLOCKED.

## Planner gate

Main local fixture/contract run: `mcp-discovery`, `keyword-discovery-planner`, `keyword-discovery-provider`, `keyword-discovery-context` → **22 PASS/0 failed/0 skipped**. No live providers, no actual analysis/session created. Fixture pass is not runtime/provider qualification.

NOT RUN LIVE. Campaign/adgroup successful reads are user-supplied connector evidence, not Planner authorization/response. Discovery can use inventory seeds up to20 and save a local analysis session. Planner source may be skipped, unavailable or partial; nonempty inventory candidates do not prove Planner response.

## User-supplied startup/runtime log evidence

User supplied runtime logs for30/11/2026: Next Ready/startup completed, Google setting key NAMES loaded, missingRequired0/warnings0, nbaMode dry_run. This does not provide source SHA or prove Planner/authenticated tools/list. Key presence/startup-check success is not provider authentication.

At04:30Z the supplied logs explicitly show Meta `code190/subcode460` session invalidated (password/security-session change); NBA/fatigue/insights Meta readers fail. This is auth failure, not rate limit. It is independent of Google Planner; do not change Google credentials from these logs. Job-health ok indicates schedule/run evidence, not proof Meta data is healthy. Legacy side-effect jobs still appear, so NBA dry_run does not mean every job is read-only. No token rotation/job pause performed here; restore Meta via secure admin reconnection and verify fresh read, not by retrying invalid token.

## Required missing evidence

1. Authenticated raw tools/list on the exact endpoint/principal (name-set/schema, not only count).
2. Vibe active deployment SHA/repo/branch/build identity, expected e1445e4 or descendant retaining discovery registration.
3. If raw list has discovery but client does not, refresh supported metadata/cache; if raw list missing it, fix deployment/artifact first.
4. Only then one bounded discovery/readback of saved session on MBC/customer2190685994/campaign24313955251/adgroup199403500023, no proposal/apply.

No live ACCEPTED claim until these gates pass. Do not send keys/tokens in chat; configure project visibility/MCP via secure client settings or supply non-secret deployment metadata.

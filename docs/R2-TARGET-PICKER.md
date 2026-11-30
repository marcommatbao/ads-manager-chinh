# R2 Search ad-group picker

Replaces manual IDs with an authorized campaign-scoped select. No auto-selection or provider mutations. Discovery POST still verifies target membership independently. Changes are limited to target route/service, shared admission extraction, panel, VI/EN proposed wording and tests/docs; credential/settings/client/Inbox work and implementation log are preserved.

GET accepts exactly one `company` and one positive 1–20 digit string `campaignId`; rejects extra/duplicate keys. Authentication and password guard precede authorization/provider creation. Uses existing authorizeDiscovery/readProvider, server-resolved customer, verified nonremoved Search parent and scoped ENABLED/PAUSED child query. IDs remain strings. Returns at most 500 targets plus cap, partial, checkedAt and source quality/reasons. Raw provider errors are never returned. Every response is private/no-store; 429 includes Retry-After 60.

Picker shares discovery's process-local one-active/three-starts-per-minute account gate, including failed reads. This deliberately limits rapid campaign switching; quota feedback is shown, with no automatic retry. No distributed rate guarantee or cache. Picker uses at most two reads with existing 15-second/no-retry/no-pagination adapter. Account auth/token transport behavior remains subject to the existing adapter limitations.

UI aborts and ignores stale target requests, resets target/results/selection on campaign change and remounts on company/date change. Enabled/paused labels include name and ID; no free ID entry. Errors, permission denial, loading, empty and capped lists have accessible status/alert feedback. VI/EN wording is proposed for BA review.

Verification commands (run sequentially):

```sh
npx vitest run tests/keyword-discovery-*.test.ts tests/keyword-discovery-ui.test.tsx
npx tsc --noEmit --incremental false
npx eslint app/api/google/keyword-discovery/targets/route.ts lib/keyword-discovery/admission.ts lib/keyword-discovery/targets.ts lib/keyword-discovery/service.ts components/search/KeywordDiscoveryPanel.tsx tests/keyword-discovery-targets.test.ts tests/keyword-discovery-ui.test.tsx
```

Verification: full keyword-discovery test command passed 34 tests in 11 files (including VI/EN static UI); TypeScript noEmit, focused ESLint and GAQL date check passed. Initial focused run also passed 17 tests across targets, existing service and UI static rendering. Route tests retain real authorizeDiscovery, company-role intersection, module capability and real target service/context checks; session/connector and registry fixtures isolate external I/O. Service tests cover scope, channel, cap, empty, failures and shared gate. UI static rendering checks both locales, two selects, no free ID input and disabled initial controls without weakening prior assertions.

Remaining risks: worker did not run browser interactions; main browser verification and exact outcomes are tracked in `ADSCOMMAND-IMPLEMENTATION-LOG.md`. Campaign switching, stale-response races, keyboard/mobile behavior and selection-reset interactions must not be considered verified by static-render tests alone. No live provider or deployment was performed. Existing SDK runtime bridge still needs authorized live read validation before release. No durable sessions, negatives changes or supervised writes included.

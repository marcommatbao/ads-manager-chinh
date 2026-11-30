# V41 Containerization timeout: bounded source fix

The reported hosted Containerization timeout is 12 minutes. Its root cause is
**not confirmed**: neither supplied local log is a full hosted v41 Docker log.

## Observed local evidence

| Phase printed by Next | /tmp/ads-meta-admin/build.log | /tmp/ads-discovery-mcp/build.log |
| --- | --- | --- |
| Read next.config.ts | 71ms | 310ms |
| Compilation | 87s | 2.3min (rounded by Next) |
| Internal TypeScript | 102s | 29.4s |
| Filesystem cache compaction | Not printed | 19.8s |
| Static generation (187 pages, 2 workers) | 5.8s | 6.7s |

Page-data collection, final optimization/tracing/copy, sanitizer, npm install,
Docker typegen/pre-tsc, image export and total wall time have no durations in
these logs. Do not sum these numbers into a total: cache compaction is printed
during TypeScript and may overlap. Both logs reach the route listing and print
`{"removed":2,"runtimeDataIncluded":false}`; this is not hosted deployment evidence.

Both logs explicitly warn at `lib/settings/google-credentials.ts:67:8`:
`fs.existsSync(file)` in `effectiveGoogleEnv` causes whole-project tracing.
Import traces include the status route, Google callback and startup
instrumentation through saved credentials. `readGoogleCredentials(file)` is
the preceding read; the warning highlights existsSync, not a measured slow read.

## Minimal change

Mark the one readFileSync and three existsSync calls in the credential module
with `turbopackIgnore: true`. These access runtime credential storage rather
than bundled assets. Default and custom file arguments, missing-file bootstrap,
JSON decoding/validation, encryption, locking and fail-closed errors are unchanged.
Custom credential files must still be provisioned at runtime; they are not build
assets to package automatically. No module/import is ignored.

Keep next.config.ts exclusions and runtime dependency includes unchanged. Keep
Docker typegen → full tsc → normal Next build, including internal TypeScript,
until comparable cold phase measurements justify any change. No dependency
removal, TypeScript bypass, resource increase or auth change is part of this fix.

## Verification and next evidence

Main independently ran tracing/phase/artifact and existing credential suites:
**46 PASS/0 failed/0 skipped**, focused ESLint and syntax checks passed.
Added `tests/build-tracing-boundary.test.ts` source guards for all four runtime
accesses, custom/default path preservation and output exclusions; source guards
do not prove emitted tracing behavior. Added build-runner fake-child tests that
assert step ordering/typecheck early failure and no logged credential arguments.

Docker now invokes `scripts/build-container.mjs`, preserving typegen, full tsc,
Next build's own type validation and artifact sanitizer. It prints safe JSON
start/finish/duration/exit markers per phase plus cgroup memory limit when readable.
It does not change CPU/RAM limits, install dependencies, omit checks or log env values.
Main measured source build is in progress; no speedup/hosted success claimed yet.

Main should run the focused source and existing credential tests, typecheck,
then inspect a permitted build for disappearance of this warning and retention
of runtime modules, with runtime credential files absent from standalone.
No speedup is claimed before measurement.

Obtain the full hosted v41 log with source SHA/job ID and timestamped Docker
steps: context transfer, npm ci, typegen, pre-tsc, Next compilation/internal tsc,
page generation, tracing/standalone copying/sanitizing and image export. Include
timeout/exit status, configured builder memory/CPU and peak/OOM metadata, without
environment values or credentials. That evidence is needed to locate the hosted
12-minute stall and compare this patch against the same build conditions.

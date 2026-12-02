# AdsCommand — deployment targets

## 2026-12-02 — Coolify cũ đã dừng theo yêu cầu người dùng

- Người dùng xác nhận dùng `https://adscommand-chinh.vibe.tinhgon.xyz` làm đích hiện tại và yêu cầu dừng toàn bộ app Coolify cũ.
- Main kiểm tra đúng app `s4ys4p3oy0byc8x99k68hsgk`, domain `https://ads-manager.mk.dev.matbao.ai`, gửi POST stop và đọc lại API: `exited:unhealthy` (đã thoát; không phải app đang chạy lỗi health).
- Không xóa application, volume, credentials hoặc cấu hình. Không tự start/redeploy bản Coolify này; các lệnh vận hành lịch sử bên dưới chỉ dùng khi có yêu cầu khôi phục rõ ràng.
- Vibe Host `/api/health` trả200 sau khi dừng Coolify. Lead/Order duplicate có bằng chứng hai Workflow runs sát nhau và hai app cùng tồn tại; chưa đối chiếu payload từng request để kết luận nhân quả hoàn toàn. Theo dõi sự kiện mới sau khi dừng; không phát lại dữ liệu cũ để thử.

## User-corrected update target — 2026-11-30

**The application the user currently wants updated is https://adscommand-chinh.vibe.tinhgon.xyz/.** Do not substitute the Coolify app below or create a duplicate.

- Historical Vibe Host project ID from `DEPLOY-BUILD-TIMEOUT.md`: `cmw8vkt4k0xwf0i5fem40rhaa`; ownership/current identity must be reverified before writes.
- Connected Vibe Host MCP on 2026-11-30 identifies account `trieunt8@matbao.com`, scopes read/deploy/runtime:write/env:write; list_projects with empty filter returns0; get_project on historical ID returns `PROJECT_NOT_FOUND`.
- Thus no Vibe Host redeploy is currently possible through this connection. General deploy scope does not grant project visibility. User must connect the owning/shared-project account through secure MCP settings; do not paste a token in chat.
- User subsequently reported manual redeploy completed. Main public read checks: `/api/health`200 with new startedAt; new discovery/policy routes401 without login. This supports fresh runtime/new route presence, not exact deployed commit or authenticated provider access. Management MCP still lists0 projects; no deployment metadata/log proof from it. The ADS connector also is not exposed as a callable tool in this Claude Code session.
- Once management project visible: verify exact URL/repo/branch/latest deployment/data paths; preserve credentials and durable paths; redeploy existing project only, wait terminal status and verify commit/health/connector. Code commit6b11539 is already on approved GitHub main; do not substitute another host for verification.

## Separate Coolify target — already deployed, not the requested Vibe Host app

Confirmed by the workspace user on 2026-11-27:

- Existing Coolify application: `s4ys4p3oy0byc8x99k68hsgk` (`ads-manager`).
- URL: https://ads-manager.mk.dev.matbao.ai
- Approved source: https://github.com/marcommatbao/ads-manager-chinh, branch `main`.
- The old GitLab source has a different history. Never force-push the local/GitHub history onto it.
- Persistent data: existing volume `s4ys4p3oy0byc8x99k68hsgk-ads-manager-data`, mounted at `/app/data`. Keep this volume and existing environment configuration during updates.
- Do not create a second beta, change access restrictions, or replace encryption/auth keys to deploy this update.

## Build and verification

Docker invokes `node scripts/build-container.mjs`: route typegen → full TypeScript check → Next build with internal validation → standalone sanitizer. Each phase emits safe JSON timing/exit markers; these diagnose hosted12-minute timeouts without disabling checks. Runtime Google credential filesystem accesses are excluded from asset tracing using `turbopackIgnore`; runtime validation and storage remain unchanged. See [v41 investigation](BUILD-V41-TIMEOUT.md). A source build or cached timing does not certify Vibe builder speed.

```bash
NODE_OPTIONS=--max-old-space-size=3072 npm run build
npx vitest run tests/budget-pacing-navigation.test.ts tests/budget-pacing.test.ts tests/budget-pacing-route.test.ts tests/budget-pacing-ui.test.tsx tests/forecast-quality.test.ts --maxWorkers=1
```

The 1,536 MB heap trial compiled successfully but ran out of heap during TypeScript validation. Keep type validation enabled. A successful local build does not prove a successful hosted deployment.

Browser acceptance must use the completed production artifact, a separate runtime working directory and TEST-only data/auth keys. Do not copy or link the real `data/` into a browser fixture runtime. Stop the temporary server after the run; watchdog must be no longer than four hours. Provider fixtures are not evidence of live Google Ads connectivity.

### Standalone artifact boundary

`npm run build` now runs `scripts/sanitize-standalone.mjs` after Next build. It inspects and removes only generated standalone-root `.env`, `.env.*`, `data`, and `.claude`, refusing symlink targets or an unexpected artifact path. Source workspace `.env`/`data` and the canonical runtime volume are never targets. Keep `.dockerignore` exclusions as defense in depth. Direct `next build` bypasses this finalizer; run `node scripts/sanitize-standalone.mjs` and verify root absence before packaging. This root check is not a full recursive secret/content scan; security gate must still review runtime bundle/source tracing and build-time variables.


## Operate the existing application

Use the existing application's controls in https://ops.matbao.ai. Start/redeploy the same app; do not run a new Compose stack in this workspace.

Authenticated API equivalents (the credential stays in the secret file):

```bash
# Start the existing application again after a stop.
curl --fail-with-body -X POST \
  -H "Authorization: Bearer $(tr -d '\n' < /run/secrets/deploy/coolify-token)" \
  https://ops.matbao.ai/api/v1/applications/s4ys4p3oy0byc8x99k68hsgk/start

# Redeploy only after the intended release has been pushed to the approved source.
curl --fail-with-body -X POST \
  -H "Authorization: Bearer $(tr -d '\n' < /run/secrets/deploy/coolify-token)" \
  'https://ops.matbao.ai/api/v1/deploy?uuid=s4ys4p3oy0byc8x99k68hsgk&force=false'
```

A returned deployment UUID means queued, not successful. Verify the deployment's terminal status, exact commit, runtime Ready/health and persistent mount before reporting completion. If a start command is queued, verify its completion too. Do not delete volumes, reset data or relax access restrictions to recover startup.

Stop/log controls are available on the same Coolify application. Existing TTL/operational labels must be inspected rather than assumed; this release does not grant a new continuous-runtime exemption.

## Rollback

Keep the previous release identifier and source configuration privately before changing source. If the new deployment fails, preserve the volume/environment and inspect bounded sanitized logs. Restoring the previous source settings alone does not restore service: the old app was already stopped/unhealthy before this release attempt. Do not claim a working rollback without runtime evidence.

# Meta admin credential persistence

The Meta settings POST now reads/decrypts and merges the existing store under its file lock, encrypts secrets and completes the atomic file replacement before changing runtime variables. Read/decryption/encryption/write failures return HTTP 500 with `ok: false`; the existing settings file and runtime credentials remain unchanged. Errors are not logged with raw exception contents. The shared atomic writer may leave an encrypted temporary file on rename failure; it does not replace the old target.

Access tokens must be nonempty strings after trimming and must not contain internal whitespace. Masked placeholders remain no-ops. A token-only update does not reapply or replace the runtime App secret. Variables actually applied are marked as originating from settings.

GET retains masked fields and legacy `connected.accessToken` / `connected.adAccountId` booleans. Added metadata: `configured` reports token presence, `source` is `settings`, `environment`, or `none`, and `authentication: "not_verified"` explicitly distinguishes configuration from provider authentication. Successful saves include the same metadata and `persisted: true`. No raw token or hash is added to responses.

`restartConflict` warns when an observed infrastructure token differs from the saved token. The original infrastructure value is retained only server-side for this route's lifetime, including subsequent saves. This is an indication based on the process's observed environment, not verification of deployment configuration or a live restart. Infrastructure changes outside the process require separate operational verification.

Meta startup remains env-first in `saved-credentials.ts`: an infrastructure token can win after restart even though an admin replacement is effective in the current process. No global authority policy, Google behavior, crypto helper, SDK, environment setting, Planner logic, or provider write capability changes.

Tests in `tests/meta-admin-persistence.test.ts` use a real temporary encrypted store, fake authorization/audit, and a fetch trap. Main combined admin/test-connection/session suites **53 PASS/0 failed**. Focused route/test lint passes; Settings UI file retains pre-existing OAuth effect lint error and unused warnings observed in HEAD, no suppression. Typecheck/full regression recorded separately. UI no longer treats save as Facebook authentication success; shows untested/restart conflict wording. No live credential, authentication, API mutation or restart performed.

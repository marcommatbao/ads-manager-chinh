# Meta test connection

`GET /api/settings/meta/test` checks saved credentials only; all URL parameters are ignored. `POST` accepts an optional JSON body with `token` and `adAccountId`. Masked/blank token values use the saved token. This endpoint does not save or change credentials. Credential changes belong to the settings endpoint and are outside this patch.

Authentication, required password change denial, and the credential-view permission guard run before body parsing or provider IO. Provider calls use GET, a Bearer Authorization header, no cache, no redirects, a shared 8-second abort deadline, and no retry. Account input must be 1–32 ASCII digits with an optional `act_` prefix; arbitrary Graph paths are rejected.

Previously `/me` success could produce `ok: true` after an account error. Success now requires both a valid `/me` identity and a successful read of the exact configured/requested account. Both `id` (`act_<digits>`) and `account_id` must match, and numeric `account_status` plus three-letter uppercase `currency` must be present. Missing account configuration is a failure. This proves token read access to the account, not business ownership, role membership, mutation permission, or eligibility to run ads. Account status is returned as evidence; it is not converted into an unsupported claim that the account is active.

Response fields:

- `configured`: a usable token was supplied or saved; does not prove authentication.
- `authenticated`: `/me` returned a valid identity during this check.
- `accountVerified`: the exact account read returned matching IDs, status and currency.
- `ok`: true only when both identity and account checks passed.
- Success: `userId`, `accountId`, `accountStatus`, `currency`. Legacy `userName`/`accountName` keys remain empty; names are not requested or returned.
- Failure: fixed safe `kind`/`error`. Authentication code 190/460 and subcode 460 are allowlisted; rate limiting is classified separately. Raw provider messages, exception text and payloads are never returned.

The handler only exports GET and POST. Provider calls cannot mutate Meta accounts. Tests in `tests/meta-test-connection.test.ts` invoke the real handlers with fake fetch and auth dependencies, covering false success, proof mismatch, sanitization, authorization ordering, masked values, ignored URL credentials, and timeout without retry.

Main ran combined admin persistence/test-connection/session suites **53 PASS/0 failed** with fake provider/auth dependencies. Focused route/test lint passed; full regression/typecheck final results recorded separately. No live provider calls, token replacement, restart or deployment performed; do not equate fixture success with restored Meta authentication.

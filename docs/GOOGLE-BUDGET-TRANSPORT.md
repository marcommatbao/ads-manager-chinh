# Google budget transport foundation

Implemented against repository base `fb7244dc8f37ecf2afa18f82c9db6ac8d7fc7ef4`.
This is code and local-test qualification, **not live transport qualification**.
No route imports the adapter. Approval-store readiness blocks, shadow no-execute,
executor unknown outcomes, reservations and permanent resource fences remain in force.

## Trusted composition

`prepareGoogleBudgetTransport({ company, accountId, campaignId })` returns the
existing `SingleAttemptBudgetAdapter` interface. A trusted server composition must
await preparation **before** calling `executeBoundedBudget`. Preparation is not
approval and does not register, consume or grant authority. Never expose this
function as a server action or accept client credentials/origins.

Preparation validates the company/account mapping and obtains one access token
through `getGoogleAdsCustomer(...).getAccessToken()`: the installed direct OAuth
provider or the existing gateway token provider. It rechecks mapping, mode,
login account and developer-token configuration after token resolution and at
use. Tokens remain in a private closure; errors contain fixed codes, never causes,
provider payloads or credentials. Gateway mode retains its existing omission of
the developer-token header. Credential resolution may itself involve provider
I/O; it happens before admission, never inside submit.

Prepared credentials expire locally after 30 monotonic seconds (the provider may
expire/revoke them sooner). Expired preparation fails closed; no refresh or replay.
The adapter's reads call the exact `collectHumanBudget` collector, including fresh
ownership and explicit sharing checks; collector SDK reads retain their existing
retry/deadline limitations. Abort checks reject late collector results, but cannot
cancel SDK work already running. This adapter does not qualify collector runtime.

Submit performs synchronous validation and constructs the request before invoking
one native Node fetch. There is no async token acquisition, preflight or refresh
between executor admission and fetch invocation. It uses POST, `redirect: "error"`,
the executor's AbortSignal and a fixed Google HTTPS origin. There is no application
retry, SDK mutate call or authentication replay. Each prepared instance is one-shot
once fetch is invoked, including errors. Preparation can be reused for executor
readback, never for a second mutation.

## Installed schema evidence

The installed v23 `google-ads-node` proto sources define:

- `services/campaign_budget_service.proto`: POST
  `/v23/customers/{customer_id=*}/campaignBudgets:mutate`, operations containing
  `update` and `google.protobuf.FieldMask update_mask`, results with `resource_name`.
- `resources/campaign_budget.proto`: `optional int64 amount_micros = 21`.
- `google-gax/build/protos/google/protobuf/field_mask.proto`, “JSON Encoding of
  Field Masks”: paths are comma-separated strings converted to lower camel case.

Accordingly REST protoJSON uses `update.amountMicros` as a decimal **string** and
`updateMask: "amountMicros"`. Its protobuf path is `amount_micros`; using a
`fieldMask` request property is incorrect. Conversion uses BigInt, requires an
exact division and positive signed-int64 result, and rejects unsafe number inputs.
Partial failure is false; the requested response contains resource names only.
A bounded response parser requires exactly the expected resource and returns only
`{ resourceName, requestId }`, with a restricted request ID alphabet and length.
A receipt is transport evidence, not verified provider attribution or permission
to release a fence. The existing executor still records unknown even on return.

## Local evidence and remaining work

`tests/google-budget-transport.test.ts` uses bounded ephemeral HTTP servers on
127.0.0.1, closes connections/server in finally, and uses fixture credentials only.
The private constructor is reached through an explicitly test-gated loopback seam;
production preparation accepts no origin or fetch override. Provider modules are
mocked for preparation tests, so no installed credential store or live API is read.
Tests exercise real native fetch and count received requests for success, 401,
429, 500, 503, receipt-then-disconnect, redirects, timeout and late completion.
They cover exact payload/headers, scope rejection before dispatch, integer limits,
malformed receipts, one token resolution and no replay.

The four deployment objectives remain distinct:

| Objective | Status / next action owned by main |
| --- | --- |
| Collector production verification | Not run; verify actual normalized integer representation, mapping/ownership and bounded runtime with authorized production reads. |
| Runtime ledger migration | Not run; verify supported shared runtime/SQLite durability, reviewed migration and rollback before enabling composition. |
| Single-attempt common writers | This isolated transport exists; integrate all writers under common admission/fencing and verify production Node/global dispatcher, proxies and intermediaries cannot replay mutations. Native fetch exposes no universal guarantee against external retries. |
| Reconciliation canary | Not activated; qualify independent receipt/attribution evidence and recovery handling, then obtain the required human operational approval for any live mutation. Desired readback alone remains insufficient. |

No build, app startup, deployment, runtime migration, live credential access, Google
request, canary, commit or push was performed for this foundation. Main must review
and validate integration before publishing. Transport tests cannot establish
production gateway refresh behavior, network intermediary policies or Google-side
receipt attribution. A revoke after admission still cannot cancel admitted provider
work; do not represent the 30-second preparation bound as closing that race.

## Verification performed

- `npx vitest run tests/google-budget-transport.test.ts tests/bounded-execution.test.ts tests/google-budget-evidence.test.ts tests/google-budget-evidence-route.test.ts tests/human-approval.test.ts` — 5 files, 135 tests passed (20 transport tests).
- `npx tsc --noEmit --incremental false` — passed after correcting target-compatible BigInt construction and reader narrowing.
- `npx eslint lib/automation/google-budget-transport.ts tests/google-budget-transport.test.ts` — passed.
- `git diff --check` — passed; HEAD remains the base above. Existing unrelated `.claude/` files were left untouched.

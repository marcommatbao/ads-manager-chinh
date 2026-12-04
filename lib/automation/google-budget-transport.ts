import { getGoogleAdsCustomer, GOOGLE_CUSTOMER_IDS, googleDevToken } from "../google-ads-client";
import { gatewayEnabled } from "../connect/gateway";
import { loginCustomerIdFor } from "../connect/store";
import { effectiveGoogleEnv } from "../settings/google-credentials";
import { isCompany } from "../companies/registry";
import { collectHumanBudget, type BudgetTarget } from "./google-budget-evidence";
import type { SingleAttemptBudgetAdapter } from "./bounded-execution";
import type { CoordinationRequest } from "./execution-coordinator";

if (typeof window !== "undefined") throw new Error("SERVER_ONLY_BUDGET_TRANSPORT");
type Auth = { token: string; login?: string; developer?: string };
export interface BudgetMutationReceipt { resourceName: string; requestId: string | null }
export interface PreparedGoogleBudgetAdapter extends SingleAttemptBudgetAdapter {
  submit(request: Readonly<CoordinationRequest>, signal: AbortSignal): Promise<BudgetMutationReceipt>;
}
const invalid = (): never => { throw new Error("GOOGLE_TRANSPORT_INVALID"); };
const id = (s: string) => /^[1-9][0-9]{0,19}$/.test(s);
function mapping(t: BudgetTarget) {
  const mapped = GOOGLE_CUSTOMER_IDS[t.company];
  if (!isCompany(t.company) || !id(t.accountId) || !id(t.campaignId) || typeof mapped !== "string" || !/^[0-9-]+$/.test(mapped) || mapped.replace(/-/g, "") !== t.accountId) invalid();
}

/** Trusted preparation BEFORE reserve/admit. Uses the installed direct/gateway
 * token provider; no credentials are acquired or refreshed in submit. Not approval. */
export async function prepareGoogleBudgetTransport(target: BudgetTarget): Promise<PreparedGoogleBudgetAdapter> {
  const t = Object.freeze({ ...target });
  try {
    mapping(t);
    const gateway = gatewayEnabled();
    const login = gateway ? loginCustomerIdFor(t.accountId) : effectiveGoogleEnv().GOOGLE_ADS_LOGIN_CUSTOMER_ID;
    const developer = gateway ? undefined : googleDevToken();
    const token = await getGoogleAdsCustomer(t.company, t.accountId).getAccessToken();
    mapping(t);
    const check = () => {
      mapping(t);
      if (gatewayEnabled() !== gateway || (gateway ? loginCustomerIdFor(t.accountId) : effectiveGoogleEnv().GOOGLE_ADS_LOGIN_CUSTOMER_ID) !== login || (!gateway && googleDevToken() !== developer)) invalid();
    };
    check();
    return prepared(t, { token, login: login?.replace(/-/g, ""), developer }, "https://googleads.googleapis.com", check);
  } catch { throw new Error("GOOGLE_TRANSPORT_PREPARATION_FAILED"); }
}

function prepared(target: BudgetTarget, auth: Auth, origin: string, check: () => void): PreparedGoogleBudgetAdapter {
  if (!auth.token || /[\r\n]/.test(auth.token) || (auth.login !== undefined && !id(auth.login)) || (auth.developer !== undefined && (!auth.developer || /[\r\n]/.test(auth.developer)))) invalid();
  const headers = new Headers({ authorization: `Bearer ${auth.token}`, "content-type": "application/json" });
  if (auth.login) headers.set("login-customer-id", auth.login);
  if (auth.developer) headers.set("developer-token", auth.developer);
  const expires = performance.now() + 30_000;
  let attempted = false;
  function binding(r: Readonly<CoordinationRequest>) {
    check();
    if (r.provider !== "google" || r.company !== target.company || r.accountId !== target.accountId || r.campaignId !== target.campaignId || !r.budgetResource || !new RegExp(`^customers/${target.accountId}/campaignBudgets/[1-9][0-9]{0,19}$`).test(r.budgetResource)) invalid();
  }
  return Object.freeze({
    transportContract: "single-attempt-no-retry-v1" as const,
    async read(r: Readonly<CoordinationRequest>, signal: AbortSignal) {
      binding(r); signal.throwIfAborted();
      if (!attempted && performance.now() >= expires) invalid();
      const evidence = await collectHumanBudget(target);
      signal.throwIfAborted(); binding(r);
      if (!attempted && performance.now() >= expires) invalid();
      return evidence.budget;
    },
    async submit(r: Readonly<CoordinationRequest>, signal: AbortSignal): Promise<BudgetMutationReceipt> {
      // Everything through fetch invocation is synchronous; no token/preflight I/O
      // after executor admission. One-shot even on rejection or ambiguous receipt.
      try {
        binding(r);
        if (attempted || performance.now() >= expires || signal.aborted || !Number.isSafeInteger(r.proposedBudgetMinor) || r.proposedBudgetMinor <= 0 || ![1,10,100,1000,10000,100000,1000000,10000000,100000000,1000000000].includes(r.moneyScale)) invalid();
        const numerator = BigInt(r.proposedBudgetMinor) * BigInt(1_000_000);
        if (numerator % BigInt(r.moneyScale)) invalid();
        const micros = numerator / BigInt(r.moneyScale);
        if (micros > BigInt("9223372036854775807")) invalid();
        const resourceName = r.budgetResource;
        const body = JSON.stringify({ operations: [{ update: { resourceName, amountMicros: String(micros) }, updateMask: "amountMicros" }], partialFailure: false, responseContentType: "RESOURCE_NAME_ONLY" });
        attempted = true;
        const response = await fetch(`${origin}/v23/customers/${target.accountId}/campaignBudgets:mutate`, { method: "POST", headers, body, signal, redirect: "error" });
        signal.throwIfAborted();
        if (!response.ok) { await response.body?.cancel(); invalid(); }
        // Bounded body consumption; never retain/log provider error payloads.
        const reader = response.body?.getReader() ?? invalid();
        let raw = "";
        const decoder = new TextDecoder();
        try {
          for (;;) {
            const part = await reader.read();
            signal.throwIfAborted();
            if (part.done) break;
            raw += decoder.decode(part.value, { stream: true });
            if (raw.length > 16384) invalid();
          }
        } finally { await reader.cancel(); }
        const data = JSON.parse(raw);
        if (signal.aborted || data.partialFailureError || !Array.isArray(data.results) || data.results.length !== 1 || data.results[0]?.resourceName !== resourceName) invalid();
        const requestId = response.headers.get("request-id");
        return { resourceName: resourceName!, requestId: requestId && /^[A-Za-z0-9_-]{1,128}$/.test(requestId) ? requestId : null };
      } catch { throw new Error("GOOGLE_MUTATION_UNCONFIRMED"); }
    },
  });
}

/** Test seam only: native fetch against an ephemeral loopback fixture. Production
 * preparation never accepts an origin, fetch implementation, or arbitrary auth. */
export function testOnlyPreparedGoogleBudgetTransport(target: BudgetTarget, auth: Auth, origin: string): PreparedGoogleBudgetAdapter {
  if (process.env.NODE_ENV !== "test" || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin) || !id(target.accountId) || !id(target.campaignId)) invalid();
  return prepared(Object.freeze({ ...target }), { ...auth }, origin, () => {});
}

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CoordinationRequest } from "../lib/automation/execution-coordinator";
const deps = vi.hoisted(() => ({ token: vi.fn(async () => "fixture-token"), mapping: { co: "123" } as Record<string,string>, gateway: false, collect: vi.fn() }));
vi.mock("../lib/google-ads-client", () => ({ GOOGLE_CUSTOMER_IDS: deps.mapping, getGoogleAdsCustomer: () => ({ getAccessToken: deps.token }), googleDevToken: () => "fixture-developer" }));
vi.mock("../lib/connect/gateway", () => ({ gatewayEnabled: () => deps.gateway }));
vi.mock("../lib/connect/store", () => ({ loginCustomerIdFor: () => "456" }));
vi.mock("../lib/settings/google-credentials", () => ({ effectiveGoogleEnv: () => ({ GOOGLE_ADS_LOGIN_CUSTOMER_ID: "456" }) }));
vi.mock("../lib/companies/registry", () => ({ isCompany: (s: string) => s === "co" }));
vi.mock("../lib/automation/google-budget-evidence", () => ({ collectHumanBudget: deps.collect }));
import { prepareGoogleBudgetTransport, testOnlyPreparedGoogleBudgetTransport } from "../lib/automation/google-budget-transport";
const target = { company: "co", accountId: "123", campaignId: "789" };
const request = { ...target, provider: "google", budgetResource: "customers/123/campaignBudgets/999", proposedBudgetMinor: 123456789, moneyScale: 1000000 } as CoordinationRequest;
const auth = { token: "fixture-token", login: "456", developer: "fixture-developer" };
type Seen = { url?: string; headers: IncomingMessage["headers"]; body: string };
async function fixture(run: (origin: string, seen: Seen[]) => Promise<void>, respond: (req: IncomingMessage, res: ServerResponse) => void) {
  const seen: Seen[] = [];
  const server = createServer((req,res) => {
    let body = "";
    req.on("data", data => { body += data; });
    req.on("end", () => { seen.push({ url:req.url, headers:req.headers, body }); respond(req,res); });
  });
  server.requestTimeout = 1000;
  const watchdog = setTimeout(() => server.closeAllConnections(), 5000);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("fixture address");
  try { await run(`http://127.0.0.1:${address.port}`, seen); }
  finally { clearTimeout(watchdog); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
}
const ok = (_req: IncomingMessage, res: ServerResponse) => { res.setHeader("request-id", "receipt_123"); res.end(JSON.stringify({ results: [{ resourceName: request.budgetResource }] })); };
afterEach(() => { vi.restoreAllMocks(); deps.token.mockClear(); deps.mapping.co = "123"; deps.gateway = false; });
describe("native single-attempt REST budget transport", () => {
  it("sends exact protoJSON, scoped headers, and a sanitized typed receipt once", async () => {
    await fixture(async (origin, seen) => {
      const adapter = testOnlyPreparedGoogleBudgetTransport(target, auth, origin);
      expect(await adapter.submit(request, new AbortController().signal)).toEqual({ resourceName: request.budgetResource, requestId: "receipt_123" });
      await expect(adapter.submit(request, new AbortController().signal)).rejects.toThrow("UNCONFIRMED");
      expect(seen).toHaveLength(1);
      expect(seen[0].url).toBe("/v23/customers/123/campaignBudgets:mutate");
      expect(seen[0].headers.authorization).toBe("Bearer fixture-token");
      expect(seen[0].headers["login-customer-id"]).toBe("456");
      expect(seen[0].headers["developer-token"]).toBe("fixture-developer");
      expect(JSON.parse(seen[0].body)).toEqual({ operations: [{ update: { resourceName: request.budgetResource, amountMicros: "123456789" }, updateMask: "amountMicros" }], partialFailure: false, responseContentType: "RESOURCE_NAME_ONLY" });
    }, ok);
  });
  it.each([401,429,500,503])("does not replay HTTP %s or leak provider errors", async status => {
    await fixture(async (origin, seen) => {
      const adapter = testOnlyPreparedGoogleBudgetTransport(target, auth, origin);
      await expect(adapter.submit(request, AbortSignal.timeout(500))).rejects.toThrow(/^GOOGLE_MUTATION_UNCONFIRMED$/);
      await expect(adapter.submit(request, AbortSignal.timeout(500))).rejects.toThrow("UNCONFIRMED");
      expect(seen).toHaveLength(1);
    }, (_req,res) => { res.statusCode = status; res.end("secret fixture-token provider-payload"); });
  });
  it("does not replay disconnect after receipt", async () => {
    await fixture(async (origin, seen) => {
      const adapter = testOnlyPreparedGoogleBudgetTransport(target, auth, origin);
      await expect(adapter.submit(request, AbortSignal.timeout(500))).rejects.toThrow("UNCONFIRMED");
      expect(seen).toHaveLength(1);
    }, req => req.socket.destroy());
  });
  it("does not follow redirects", async () => {
    await fixture(async (origin, seen) => {
      const adapter = testOnlyPreparedGoogleBudgetTransport(target, auth, origin);
      await expect(adapter.submit(request, AbortSignal.timeout(500))).rejects.toThrow("UNCONFIRMED");
      expect(seen).toHaveLength(1);
    }, (_req,res) => { res.writeHead(307, { location: "/credential-leak" }); res.end(); });
  });
  it("aborts an already received request and never replays a late response", async () => {
    let finish!: () => void;
    await fixture(async (origin, seen) => {
      const adapter = testOnlyPreparedGoogleBudgetTransport(target, auth, origin);
      const controller = new AbortController();
      const promise = adapter.submit(request, controller.signal);
      await vi.waitFor(() => expect(seen).toHaveLength(1));
      controller.abort();
      await expect(promise).rejects.toThrow("UNCONFIRMED");
      finish();
      await expect(adapter.submit(request, AbortSignal.timeout(500))).rejects.toThrow("UNCONFIRMED");
      expect(seen).toHaveLength(1);
    }, (req,res) => { finish = () => ok(req,res); });
  });
  it("times out without replay", async () => {
    await fixture(async (origin, seen) => {
      await expect(testOnlyPreparedGoogleBudgetTransport(target, auth, origin).submit(request, AbortSignal.timeout(80))).rejects.toThrow("UNCONFIRMED");
      expect(seen).toHaveLength(1);
    }, () => {});
  });
  it("rejects cancellation after response headers while reading the body", async () => {
    await fixture(async (origin, seen) => {
      await expect(testOnlyPreparedGoogleBudgetTransport(target, auth, origin).submit(request, AbortSignal.timeout(80))).rejects.toThrow("UNCONFIRMED");
      expect(seen).toHaveLength(1);
    }, (_req, res) => { res.writeHead(200); res.write('{"results":['); });
  });
  it("rejects expired preparation before dispatch", async () => {
    await fixture(async (origin, seen) => {
      const adapter = testOnlyPreparedGoogleBudgetTransport(target, auth, origin);
      vi.spyOn(performance, "now").mockReturnValue(performance.now() + 30001);
      await expect(adapter.submit(request, AbortSignal.timeout(500))).rejects.toThrow("UNCONFIRMED");
      await expect(adapter.read(request, AbortSignal.timeout(500))).rejects.toThrow("INVALID");
      expect(seen).toHaveLength(0);
    }, ok);
  });
  it("rejects scope, aborted, unsafe/inexact/int64 overflow amounts before network", async () => {
    await fixture(async (origin,seen) => {
      for (const patch of [{ accountId: "124" }, { company:"other" }, { provider:"meta" }, { campaignId:"790" }, { budgetResource:"customers/124/campaignBudgets/999" }, { proposedBudgetMinor: Number.MAX_SAFE_INTEGER+1 }, { proposedBudgetMinor: 1, moneyScale:10000000 }, { proposedBudgetMinor:Number.MAX_SAFE_INTEGER, moneyScale:1 }]) {
        await expect(testOnlyPreparedGoogleBudgetTransport(target,auth,origin).submit({ ...request,...patch } as CoordinationRequest, AbortSignal.timeout(500))).rejects.toThrow("UNCONFIRMED");
      }
      await expect(testOnlyPreparedGoogleBudgetTransport(target,auth,origin).submit(request,AbortSignal.abort())).rejects.toThrow("UNCONFIRMED");
      expect(seen).toHaveLength(0);
    }, ok);
  });
  it("keeps conversion exact beyond safe-number micros", async () => {
    await fixture(async (origin,seen) => {
      await testOnlyPreparedGoogleBudgetTransport(target,auth,origin).submit({ ...request, proposedBudgetMinor:Number.MAX_SAFE_INTEGER, moneyScale:1000 }, AbortSignal.timeout(500));
      expect(JSON.parse(seen[0].body).operations[0].update.amountMicros).toBe("9007199254740991000");
    },ok);
  });
  it("rejects malformed or oversized receipts and sanitizes request IDs", async () => {
    for (const body of ["{}", "x".repeat(17000), JSON.stringify({ results:[{ resourceName:"wrong" }] }), JSON.stringify({ partialFailureError:{ message:"secret" }, results:[{ resourceName:request.budgetResource }] })]) {
      await fixture(async (origin,seen) => {
        await expect(testOnlyPreparedGoogleBudgetTransport(target,auth,origin).submit(request,AbortSignal.timeout(500))).rejects.toThrow(/^GOOGLE_MUTATION_UNCONFIRMED$/);
        expect(seen).toHaveLength(1);
      }, (_req,res) => res.end(body));
    }
  });
  it.each([false,true])("prepares token exactly once in gateway=%s before submit, with no refresh/replay", async gateway => {
    deps.gateway = gateway;
    // Preparation itself has no provider fetch; point its fixed production fetch
    // at a loopback server only inside the test, preserving native fetch behavior.
    await fixture(async (origin,seen) => {
      const native = globalThis.fetch;
      const fetchSpy = vi.spyOn(globalThis,"fetch").mockImplementation((url, init) => native(String(url).replace("https://googleads.googleapis.com",origin),init));
      const adapter = await prepareGoogleBudgetTransport(target);
      expect(deps.token).toHaveBeenCalledTimes(1);
      expect(fetchSpy).not.toHaveBeenCalled();
      await expect(adapter.submit(request,AbortSignal.timeout(500))).rejects.toThrow("UNCONFIRMED");
      expect(deps.token).toHaveBeenCalledTimes(1);
      expect(seen).toHaveLength(1);
      expect(seen[0].headers["developer-token"]).toBe(gateway ? undefined : "fixture-developer");
    }, (_req,res) => { res.statusCode=401; res.end(); });
  });
  it("rejects wrong mapping before acquiring token and rechecks mapping after acquisition", async () => {
    deps.mapping.co="124";
    await expect(prepareGoogleBudgetTransport(target)).rejects.toThrow(/^GOOGLE_TRANSPORT_PREPARATION_FAILED$/);
    expect(deps.token).not.toHaveBeenCalled();
    deps.mapping.co="123";
    deps.token.mockImplementationOnce(async () => { deps.mapping.co="124"; return "fixture-token"; });
    await expect(prepareGoogleBudgetTransport(target)).rejects.toThrow(/^GOOGLE_TRANSPORT_PREPARATION_FAILED$/);
  });
  it("uses the exact collector for reads and checks cancellation after late resolution", async () => {
    const controller = new AbortController();
    deps.collect.mockImplementationOnce(async () => { controller.abort(); return { budget:{} }; });
    const adapter = testOnlyPreparedGoogleBudgetTransport(target,auth,"http://127.0.0.1:1");
    await expect(adapter.read(request,controller.signal)).rejects.toThrow();
    expect(deps.collect).toHaveBeenCalledWith(target);
  });
  it("returns fresh collector budgets and rejects mapping drift before dispatch", async () => {
    const state = { ...target, budgetMinor:123 };
    deps.collect.mockResolvedValueOnce({ budget:state });
    const adapter = await prepareGoogleBudgetTransport(target);
    expect(await adapter.read(request, AbortSignal.timeout(500))).toBe(state);
    deps.mapping.co = "124";
    await expect(adapter.submit(request, AbortSignal.timeout(500))).rejects.toThrow("UNCONFIRMED");
    expect(deps.token).toHaveBeenCalledTimes(1);
  });
  it("rejects arbitrary test origins", () => {
    expect(() => testOnlyPreparedGoogleBudgetTransport(target,auth,"https://example.com")).toThrow("INVALID");
  });
});

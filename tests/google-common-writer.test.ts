import { describe, it, expect, vi, beforeEach } from "vitest";
const state = vi.hoisted(() => ({ enrolled: new Set<string>(), corrupt: false, gateway: false,
  update: vi.fn(), mutate: vi.fn(), create: vi.fn(), query: vi.fn() }));
vi.mock("google-ads-api", () => ({ GoogleAdsApi: class {
  Customer() { return { campaignBudgets: { update: state.update, create: state.create }, mutateResources: state.mutate, query: state.query }; }
} }));
vi.mock("@/lib/google/gateway-customer", () => ({ GatewayCustomer: class {
  campaignBudgets = { update: state.update, create: state.create };
  mutateResources = state.mutate; query = state.query;
} }));
vi.mock("@/lib/google/budget-writer-boundary", async importOriginal => {
  const real = await importOriginal<typeof import("@/lib/google/budget-writer-boundary")>();
  return { ...real, guardGoogleBudgetCustomer: (c: Parameters<typeof real.guardGoogleBudgetCustomer>[0], id: string) =>
    real.guardGoogleBudgetCustomer(c, id, account => {
      if (state.corrupt) throw new Error("ENROLLMENT_UNAVAILABLE");
      return state.enrolled.has(account);
    }) };
});
vi.mock("@/lib/settings/google-credentials", () => ({ effectiveGoogleEnv: () => ({
  GOOGLE_ADS_CUSTOMER_ID_TEST: "123-456", GOOGLE_ADS_CLIENT_ID: "synthetic", GOOGLE_ADS_CLIENT_SECRET: "synthetic",
}) }));
vi.mock("@/lib/companies/registry", () => ({ companyIds: () => ["TEST"], companyDef: () => ({ envSuffix: "TEST" }) }));
vi.mock("@/lib/companies", () => ({ envFor: () => "123-456" }));
vi.mock("@/lib/connect/gateway", () => ({ gatewayEnabled: () => state.gateway, getGatewayToken: vi.fn(() => { throw Error("NO_NETWORK"); }) }));
vi.mock("@/lib/connect/store", () => ({ gatewayCustomerIdFor: () => "123-456", loginCustomerIdFor: () => "999", readConnect: () => ({ google: { connectionId: "synthetic" } }) }));
import { getGoogleAdsCustomer, gatewayGoogleCustomer } from "@/lib/google-ads-client";
import { googleAdsClient } from "@/lib/google-client";
import type { Customer } from "google-ads-api";
const resource = (amount: number, account = "123456") => ({ resource_name: `customers/${account}/campaignBudgets/7`, amount_micros: amount });
// Exercise the alternative factory's actual customer despite TS private visibility.
const alternative = () => (googleAdsClient as unknown as { getCustomer(id: string): Customer }).getCustomer("123-456");
beforeEach(() => {
  vi.clearAllMocks(); state.enrolled.clear(); state.corrupt = false; state.gateway = false;
  vi.stubEnv("GOOGLE_ADS_CLIENT_ID", "synthetic"); vi.stubEnv("GOOGLE_ADS_CLIENT_SECRET", "synthetic"); vi.stubEnv("GOOGLE_ADS_REFRESH_TOKEN", "synthetic");
});
describe.each(["direct", "gateway", "alternative", "alternative gateway"])("%s SDK boundary", mode => {
  const customer = () => {
    state.gateway = mode.includes("gateway");
    return mode.startsWith("alternative") ? alternative() : getGoogleAdsCustomer("TEST", "123456");
  };
  it("denies forward, inverse and mixed batches before any SDK send", async () => {
    const c = customer(); state.enrolled.add("123456");
    for (const amount of [200, 100]) await expect(c.campaignBudgets.update([resource(amount)])).rejects.toThrow("COMMON_WRITER_DENIED");
    await expect(c.mutateResources([
      { entity: "campaign", operation: "update", resource: { status: 2 } },
      { entity: "campaign_budget", operation: "update", resource: resource(200) },
    ] as never)).rejects.toThrow("COMMON_WRITER_DENIED");
    expect(state.update).not.toHaveBeenCalled(); expect(state.mutate).not.toHaveBeenCalled();
  });
  it("denies masks, nested operations and missing amount clears", async () => {
    const c = customer(); state.enrolled.add("123456");
    for (const mask of ["amount_micros", { paths: ["amountMicros"] }, { paths: ["*"] }]) {
      await expect(c.mutateResources([{ campaignBudgetOperation: { update: { resourceName: resource(1).resource_name }, updateMask: mask } }] as never)).rejects.toThrow("COMMON_WRITER_DENIED");
    }
    await expect(c.campaignBudgets.update([{ resourceName: resource(1).resource_name, amountMicros: 0 }] as never)).rejects.toThrow();
    expect(state.update).not.toHaveBeenCalled(); expect(state.mutate).not.toHaveBeenCalled();
  });
  it("checks resource account as well as bound account", async () => {
    const c = customer(); state.enrolled.add("777");
    await expect(c.campaignBudgets.update([resource(100, "777")])).rejects.toThrow("COMMON_WRITER_DENIED");
    state.enrolled.clear(); state.enrolled.add("123456");
    await expect(c.mutateResources([{ entity: "campaign_budget", operation: "update", resource: resource(100, "777") }] as never)).rejects.toThrow();
    expect(state.update).not.toHaveBeenCalled(); expect(state.mutate).not.toHaveBeenCalled();
  });
  it("does not turn validateOnly into a bypass or accidentally write", async () => {
    const c = customer(); state.enrolled.add("123456");
    await expect(c.campaignBudgets.update([resource(1)], { validate_only: true })).rejects.toThrow();
    await expect(c.mutateResources([{ entity: "campaign_budget", operation: "update", resource: resource(1) }] as never, { validate_only: true })).rejects.toThrow();
    expect(state.update).not.toHaveBeenCalled(); expect(state.mutate).not.toHaveBeenCalled();
    state.enrolled.clear(); const ops = [{ entity: "campaign_budget", operation: "update", resource: resource(1) }];
    await c.mutateResources(ops as never, { validate_only: true });
    expect(state.mutate).toHaveBeenCalledWith(ops, { validate_only: true });
  });
  it("preserves unenrolled writes, enrolled status/create and reads", async () => {
    const c = customer(); const rows = [resource(1)];
    await c.campaignBudgets.update(rows); expect(state.update).toHaveBeenCalledWith(rows);
    state.enrolled.add("123456");
    await c.campaignBudgets.create(rows);
    const ops = [{ entity: "campaign", operation: "update", resource: { status: 2 } }, { entity: "campaign_budget", operation: "create", resource: resource(2) }];
    await c.mutateResources(ops as never); expect(state.mutate).toHaveBeenCalledWith(ops);
    state.corrupt = true;
    await c.query("synthetic query");
    await expect(c.campaignBudgets.update(rows)).rejects.toThrow("ENROLLMENT_UNAVAILABLE");
    expect(state.update).toHaveBeenCalledTimes(1);
  });
});
it("rejects company/account mismatch before constructing customer", () => {
  expect(() => getGoogleAdsCustomer("TEST", "777")).toThrow("MAPPING_MISMATCH");
});
it("gateway direct account factory shares normalized protection", async () => {
  state.enrolled.add("123456");
  await expect(gatewayGoogleCustomer("123-456").campaignBudgets.update([resource(1)])).rejects.toThrow();
  expect(state.update).not.toHaveBeenCalled();
});
it("production default is disabled without consulting any durable storage", async () => {
  const real = await vi.importActual<typeof import("@/lib/google/budget-writer-boundary")>("@/lib/google/budget-writer-boundary");
  const c = real.guardGoogleBudgetCustomer({ campaignBudgets: { update: state.update } } as unknown as Customer, "123456");
  await c.campaignBudgets.update([resource(1)]); expect(state.update).toHaveBeenCalledTimes(1);
});

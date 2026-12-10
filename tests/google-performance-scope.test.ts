import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/lib/auth";

const m = vi.hoisted(() => ({ query: vi.fn(), customer: vi.fn(), configured: { MBC: "mbc", MBI: "mbi" } as Record<string, string> }));
vi.mock("google-ads-api", () => ({ GoogleAdsApi: class {
  Customer(options: { customer_id: string }) {
    m.customer(options.customer_id);
    return { query: (query: string) => m.query(options.customer_id, query) };
  }
} }));
vi.mock("@/lib/connect/gateway", () => ({ gatewayEnabled: () => false }));
vi.mock("@/lib/connect/store", () => ({ gatewayCustomerIdFor: vi.fn(), loginCustomerIdFor: vi.fn() }));
vi.mock("@/lib/companies/registry", () => ({ companyIds: () => Object.keys(m.configured) }));
vi.mock("@/lib/companies", () => ({ envFor: (id: string) => m.configured[id] }));
vi.mock("@/lib/google-ads-client", () => ({ GOOGLE_CUSTOMER_IDS: m.configured, googleDevToken: () => undefined }));
vi.mock("@/lib/google/budget-writer-boundary", () => ({ guardGoogleBudgetCustomer: (customer: unknown) => customer }));
vi.mock("@/lib/meta-client", () => ({ metaClient: {}, initMetaClient: vi.fn() }));
vi.mock("@/lib/permissions", () => ({
  getCompaniesForRole: (user: { companies: string[] }) => user.companies,
  canAccessCompany: (user: { companies: string[] }, company: string) => user.companies.includes(company),
}));
import { googleAdsClient } from "@/lib/google-client";
import { getGoogleCampaignPerformance } from "@/lib/campaigns/performance";

const date = { from: "2026-12-01", to: "2026-12-07" };
const user = (companies: string[]) => ({ companies } as SessionUser);
const performance = (company: string) => getGoogleCampaignPerformance(user([company]), { company, ...date });
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-08T00:00:00Z"));
  vi.stubEnv("GOOGLE_ADS_CLIENT_ID", "test-only-client");
  vi.stubEnv("GOOGLE_ADS_CLIENT_SECRET", "test-only-secret");
  vi.stubEnv("GOOGLE_ADS_REFRESH_TOKEN", "test-only-token");
  vi.clearAllMocks();
  m.query.mockImplementation(async (account: string) => [{
    campaign: { id: "same-id", name: account, status: "ENABLED" },
    metrics: { clicks: account === "mbc" ? 3 : 7, cost_micros: 1000000, unique_users: account === "mbc" ? 30 : 70 },
  }]);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("Google performance request-local account scope (real service and client, mocked SDK)", () => {
  it.each(["MBC", "MBI"])("%s never reads the other company's failing account", async company => {
    const target = m.configured[company];
    m.query.mockImplementation(async (account: string) => {
      if (account !== target) throw new Error("invalid_grant");
      return [{ campaign: { id: "1", name: account }, metrics: { unique_users: 12 } }];
    });
    expect((await performance(company)).campaigns).toHaveLength(1);
    expect(m.query.mock.calls.map(([account]) => account)).toEqual([target, target, target]);
  });

  it("simultaneous company requests stay isolated and duplicate campaign IDs join by account", async () => {
    const [mbc, mbi] = await Promise.all([performance("MBC"), performance("MBI")]);
    expect(mbc.campaigns[0].metrics).toMatchObject({ clicks: 3, uniqueUsers: 30 });
    expect(mbi.campaigns[0].metrics).toMatchObject({ clicks: 7, uniqueUsers: 70 });
    expect(m.query.mock.calls.filter(([id]) => id === "mbc")).toHaveLength(3);
    expect(m.query.mock.calls.filter(([id]) => id === "mbi")).toHaveLength(3);
    const all = await getGoogleCampaignPerformance(user(["MBC", "MBI"]), date);
    expect(all.campaigns.map(c => [c.accountId, c.metrics.clicks, c.metrics.uniqueUsers])).toEqual([
      ["mbc", 3, 30], ["mbi", 7, 70],
    ]);
  });

  it("keeps a failed target visible while another simultaneous request succeeds", async () => {
    m.query.mockImplementation(async (account: string) => {
      if (account === "mbi") throw new Error("invalid_grant");
      return [{ campaign: { id: "1" }, metrics: {} }];
    });
    const [mbc, mbi] = await Promise.allSettled([performance("MBC"), performance("MBI")]);
    expect(mbc.status).toBe("fulfilled");
    expect(mbi.status).toBe("rejected");
    if (mbi.status === "rejected") expect(mbi.reason.message).toContain("invalid_grant");
  });

  it("explicit empty scope performs no SDK reads in all three methods and service", async () => {
    expect(await googleAdsClient.getCampaigns([])).toEqual([]);
    expect(await googleAdsClient.getCampaignInsights(date, false, [])).toEqual([]);
    expect(await googleAdsClient.getUniqueUsersByCampaign(date, [])).toMatchObject({ byCampaign: new Map(), error: null });
    expect((await getGoogleCampaignPerformance(user([]), date)).campaigns).toEqual([]);
    expect(m.query).not.toHaveBeenCalled();
    expect(m.customer).not.toHaveBeenCalled();
  });

  it("omitted scope still reads all configured accounts in all three methods", async () => {
    expect(await googleAdsClient.getCampaigns()).toHaveLength(2);
    expect(await googleAdsClient.getCampaignInsights(date, true)).toHaveLength(2);
    const unique = await googleAdsClient.getUniqueUsersByCampaign(date);
    expect(unique.byAccountCampaign).toEqual(new Map([["mbc:same-id", 30], ["mbi:same-id", 70]]));
    expect(m.query.mock.calls.map(([id]) => id)).toEqual(["mbc", "mbi", "mbc", "mbi", "mbc", "mbi"]);
    expect(m.query.mock.calls[2][1]).not.toContain("AND campaign.status");
  });

  it("denies mixed configured/unconfigured scope before any SDK read", async () => {
    await expect(googleAdsClient.getCampaigns(["mbc", "outside"])).rejects.toThrow("unconfigured");
    await expect(googleAdsClient.getCampaignInsights(date, false, ["outside"])).rejects.toThrow("unconfigured");
    await expect(googleAdsClient.getUniqueUsersByCampaign(date, ["outside"])).rejects.toThrow("unconfigured");
    await expect(getGoogleCampaignPerformance(user(["MBC"]), { company: "MBI", ...date })).rejects.toThrow("Access denied");
    expect(m.query).not.toHaveBeenCalled();
  });

  it("rejects stale service mappings instead of widening to other configured accounts", async () => {
    const scope = vi.spyOn(googleAdsClient, "customerIds", "get").mockReturnValue(["mbi"]);
    try {
      await expect(performance("MBC")).rejects.toThrow("unconfigured");
      expect(m.query).not.toHaveBeenCalled();
    } finally {
      scope.mockRestore();
    }
  });

  it("reports unique-users provider failure explicitly without inventing zero", async () => {
    m.query.mockImplementation(async (_account: string, query: string) => {
      if (query.includes("metrics.unique_users")) throw new Error("invalid_grant");
      return [{ campaign: { id: "1" }, metrics: {} }];
    });
    const result = await performance("MBC");
    expect(result.uniqueUsersError).toContain("invalid_grant");
    expect(result.campaigns[0].metrics.uniqueUsers).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({
  meta: vi.fn(), graph: vi.fn(), google: vi.fn(), insights: vi.fn(),
  support: 0, manual: 0, allowed: ["MBC", "MBI"],
}));
vi.mock("@/lib/meta-client", () => ({
  metaClient: { getCampaigns: m.meta }, graphFetch: m.graph,
  isMetaRateLimitError: () => false, noteMetaRateLimit: vi.fn(),
  isMetaTransientInsightError: () => false, describeMetaError: () => "provider_error",
}));
vi.mock("@/lib/google-client", () => ({ googleAdsClient: {
  getCampaigns: m.google, getCampaignInsights: m.insights,
}, convertMicros: (n: number) => n / 1e6 }));
vi.mock("fs", () => ({ promises: {
  readFile: vi.fn().mockRejectedValue(new Error("fixture: no cache")),
  mkdir: vi.fn(), writeFile: vi.fn(),
} }));
vi.mock("@/lib/company-detect", () => ({ detectCompany: (name: string) => name.includes("MBI") ? "MBI" : "MBC" }));
vi.mock("@/lib/nba/collectors/helpers", () => ({
  detectCompany: (c: { company: string }) => c.company,
  platformOf: (c: { platform: string }) => c.platform,
}));
vi.mock("@/lib/settings/ad-channels", () => ({ kpiChannelKeys: () => ["facebook", "google"] }));
vi.mock("@/lib/finance/manual-spend", () => ({ getManualSpendForMonth: async () => ({
  MBC: { total: m.manual, breakdown: m.manual ? [{ channel: "other", amount: m.manual }] : [] },
  MBI: { total: 0, breakdown: [] },
}) }));
vi.mock("@/lib/settings/kpi-store", () => ({
  getMonthKpi: () => ({}), getEffectiveMonthKpi: () => ({}),
  extraSpendSummary: () => ({ MBC: { partnerSupport: m.support }, MBI: { partnerSupport: m.support } }),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: "fixture" }) }));
vi.mock("@/lib/permissions", () => ({ getCompaniesForRole: () => m.allowed }));

beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks();
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-10T03:00:00Z"));
  vi.stubEnv("MATBAO_REPORT_API", "https://reports.test");
  vi.stubEnv("META_ACCESS_TOKEN", "fixture-token"); vi.stubEnv("META_AD_ACCOUNT_ID", "fixture-account");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (!url.startsWith("https://reports.test/")) throw new Error("NETWORK FORBIDDEN");
    return Response.json({ data: url.includes("count-revenue") ? { totalRevenue: 10000, totalCount: 10 } : 5 });
  }));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  m.support = 0; m.manual = 0; m.allowed = ["MBC", "MBI"];
  m.meta.mockResolvedValue([{ id: "fb", name: "MBC fixture", status: "ACTIVE" }]);
  m.graph.mockResolvedValue(Response.json({ data: [{ campaign_id: "fb", spend: "1200" }] }));
  // Each invocation needs its own Response body (comparison/retry).
  m.graph.mockImplementation(async () => Response.json({ data: [{ campaign_id: "fb", spend: "1200" }] }));
  m.google.mockResolvedValue([]); m.insights.mockResolvedValue([]);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

async function request(query = "month=2026-12") {
  const { GET } = await import("@/app/api/finance/company-pnl/route");
  const response = await GET(new NextRequest(`http://fixture.test/api/finance/company-pnl?${query}`));
  expect(response.status).toBe(200);
  return response.json();
}

describe("company P&L actual handler + service + gather, fixture providers only", () => {
  it("retains Meta when Google fails with invalid_grant; hides dependent aggregates", async () => {
    m.google.mockRejectedValue(new Error("invalid_grant secret=DO_NOT_EXPOSE"));
    const result = await request();
    expect(result.companies.MBC).toMatchObject({ spendFacebook: 1200, spendGoogle: null,
      spendGoogleError: "reauthorization_required (invalid_grant)", spendFacebookError: null,
      spendStatus: "partial", totalSpend: null, netSpend: null, costPerOrder: null, adCostRatioPct: null });
    expect(result.companies.MBC.spendByChannel).toMatchObject({ facebook: 1200, google: null });
    expect(JSON.stringify(result)).not.toContain("DO_NOT_EXPOSE");
  });
  it("both transport failures produce unavailable/null, never fake zero efficiency", async () => {
    m.meta.mockRejectedValue(new TypeError("fetch failed https://secret.test/?access_token=PRIVATE"));
    m.google.mockRejectedValue(new TypeError("fetch failed"));
    const result = await request();
    for (const company of Object.values(result.companies) as Record<string, unknown>[]) {
      expect(company).toMatchObject({ spendStatus: "unavailable", spendGoogle: null, spendFacebook: null,
        totalSpend: null, netSpend: null, costPerOrder: null,
        spendFacebookError: "transport_error", spendGoogleError: "transport_error" });
    }
    expect(result.companies.MBC.adCostRatioPct).toBeNull();
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
  });
  it("retains Google on Meta failure with separately attributed safe errors", async () => {
    m.meta.mockRejectedValue(new Error("fetch failed"));
    m.insights.mockResolvedValue([{ campaignId: "gg", campaignName: "MBI fixture", accountId: "fixture",
      impressions: 2, clicks: 1, costMicros: 800e6, conversions: 1, conversionsValue: 0 }]);
    const result = await request();
    expect(result.companies.MBI).toMatchObject({ spendGoogle: 800, spendFacebook: null,
      spendFacebookError: "transport_error", spendGoogleError: null, totalSpend: null });
  });
  it("successful empty providers remain measured zero", async () => {
    m.meta.mockResolvedValue([]);
    const result = await request();
    expect(result.companies.MBC).toMatchObject({ spendStatus: "complete", spendGoogle: 0,
      spendFacebook: 0, totalSpend: 0, netSpend: 0, costPerOrder: 0, adCostRatioPct: 0 });
  });
  it("preserves subsidy clamp for complete data, never clamps incomplete data to fake zero", async () => {
    m.support = 2000;
    expect((await request()).companies.MBC).toMatchObject({ totalSpend: 1200, netSpend: 0, costPerOrder: 0 });
    m.google.mockRejectedValue(new Error("invalid_grant"));
    expect((await request("month=2026-11")).companies.MBC).toMatchObject({ partnerSupport: 2000, totalSpend: null, netSpend: null, costPerOrder: null });
  });
  it("keeps manual spend when both providers fail, but leaves the total unknown", async () => {
    m.manual = 300; m.meta.mockRejectedValue(new Error("timeout")); m.google.mockRejectedValue(new Error("invalid_grant"));
    expect((await request()).companies.MBC).toMatchObject({ spendStatus: "partial", spendManual: 300,
      spendByChannel: { other: 300 }, totalSpend: null, netSpend: null });
  });
  it("retries Google-only degraded responses after 60 seconds, not ten minutes", async () => {
    m.google.mockRejectedValueOnce(new Error("invalid_grant"));
    expect((await request()).companies.MBC.spendGoogle).toBeNull();
    vi.advanceTimersByTime(59000);
    expect((await request()).companies.MBC.spendGoogle).toBeNull();
    expect(m.google).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect((await request()).companies.MBC.spendGoogle).toBe(0);
    expect(m.google).toHaveBeenCalledTimes(2);
  });
  it("suppresses incomplete spend comparisons, preserves complete comparisons", async () => {
    expect((await request("month=2026-12&compare=1")).comparison.MBC.totalSpend).not.toBeNull();
    m.google.mockRejectedValueOnce(new Error("invalid_grant"));
    const result = await request("month=2026-11&compare=1");
    expect(result.comparison.MBC.totalSpend).toBeNull();
    expect(result.comparison.MBC.revenue).not.toBeNull();
  });
  it("rejects a spend trend when only the previous period failed", async () => {
    m.google.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("invalid_grant"));
    const result = await request("month=2026-12&compare=1");
    expect(result.companies.MBC.totalSpend).toBe(1200);
    expect(result.comparison.MBC.totalSpend).toBeNull();
  });
  it("normalizes timeout and unknown provider payloads without reflecting them", async () => {
    m.meta.mockRejectedValue(new Error("request timed out token=PRIVATE"));
    m.google.mockRejectedValue(new Error("upstream payload PRIVATE"));
    const result = await request();
    expect(result.companies.MBC).toMatchObject({ spendFacebookError: "timeout", spendGoogleError: "provider_error" });
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
  });
  it("preserves company response authorization", async () => {
    m.allowed = ["MBI"];
    expect(Object.keys((await request()).companies)).toEqual(["MBI"]);
  });
});

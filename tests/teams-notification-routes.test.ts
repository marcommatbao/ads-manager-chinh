import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { provisionTeamsClaims } from "@/lib/teams-notification-claim";

const mocks = vi.hoisted(() => ({ search: vi.fn(), finish: vi.fn(), mark: vi.fn(), customer: vi.fn(), recentCustomer: vi.fn(() => false), leadIds: new Set<number>(), draftIds: new Set([999]), paidIds: new Set([999]) }));
vi.mock("@/lib/cron-auth", () => ({ checkCronAuth: () => ({ ok: true }) }));
vi.mock("@/lib/jobs/cron-guard", () => ({ startJobRun: async () => ({ blocked: false, finish: mocks.finish }) }));
vi.mock("@/lib/odoo-client", () => ({ searchRead: mocks.search }));
vi.mock("@/lib/leads-notify", () => ({ getNotifiedIds: () => mocks.leadIds, markNotified: mocks.mark, wasCustomerRecentlyNotified: mocks.recentCustomer, markCustomerNotified: mocks.customer, wasLeadRecentlyNotified: () => false }));
vi.mock("@/lib/orders-notify", () => ({
  getNotifiedDraftIds: () => mocks.draftIds, getNotifiedPaidIds: () => mocks.paidIds, getNotifiedCancelIds: () => new Set([999]),
  getLastCheckedAt: () => null, touchLastChecked: vi.fn(),
  markNotifiedDraft: mocks.mark, markNotifiedPaid: mocks.mark, markNotifiedCancel: mocks.mark,
  wasPhoneRecentlyNotified: () => false, markPhoneNotified: vi.fn(),
  getBacklogSilencedAt: () => "set", getPaidBacklogSilencedAt: () => "set", getCancelBacklogSilencedAt: () => "set",
  getNoFilterRolloutSilencedAt: () => "set", getCustomerSourceRolloutSilencedAt: () => "set",
  markBacklogSilenced: vi.fn(), markPaidBacklogSilenced: vi.fn(), markCancelBacklogSilenced: vi.fn(),
  markNoFilterRolloutSilenced: vi.fn(), markCustomerSourceRolloutSilenced: vi.fn(), logNotifyEvents: vi.fn(),
}));
vi.mock("@/lib/mbi-order-sources", () => ({ NOTIFY_ORDER_DOMAIN: [], isNotifiableOrder: () => true, mbiSourceLabel: () => "online" }));
import { GET as leads } from "@/app/api/cron/leads-notify/route";
import { GET as orders } from "@/app/api/cron/orders-notify/route";
let dir: string;
let fetchMock: ReturnType<typeof vi.fn>;
const request = () => new NextRequest("http://localhost/test");
beforeEach(() => {
  mocks.leadIds.clear(); mocks.draftIds.clear(); mocks.draftIds.add(999);
  vi.clearAllMocks(); dir = mkdtempSync(path.join(tmpdir(), "teams-route-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  vi.stubEnv("ODOO_URL", "https://example.invalid"); vi.stubEnv("ODOO_DB", "test"); vi.stubEnv("ODOO_LOGIN", "test-account");
  vi.stubEnv("TEAMS_WEBHOOK_MATBAOIN", "https://example.invalid/leads");
  vi.stubEnv("TEAMS_WEBHOOK_ORDERS_MATBAOIN", "https://example.invalid/orders");
  vi.stubEnv("TEAMS_WEBHOOK_PAID_MATBAOIN", "https://example.invalid/paid");
  vi.stubEnv("ORDERS_NOTIFY_CANCEL", "on");
  fetchMock = vi.fn(async () => new Response("", { status: 202 })); vi.stubGlobal("fetch", fetchMock);
  mocks.mark.mockImplementation(() => {});
  mocks.recentCustomer.mockReturnValue(false);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }); });
function init() {
  // Only isolated temporary storage, never the workspace data directory.
  mkdirSync(path.join(dir, "data"));
  provisionTeamsClaims(path.join(dir, "data", "teams-notification-claims.sqlite"), "test-admin");
}
const lead = { id: 1, name: "Test", partner_name: "Test", phone: false, team_id: false };
function orderSource(event: string) {
  mocks.search.mockImplementation(async (model: string, domain: unknown[]) => {
    if (model !== "sale.order") return [];
    const state = domain.find(v => Array.isArray(v) && v[0] === "state") as unknown[];
    const matches = event === "draft" ? state?.[1] === "in" : state?.[2] === (event === "paid" ? "sale" : "cancel");
    return matches ? [{ id: 42, name: "S42", create_date: "2026-12-01 00:00:00", write_date: "2026-12-01 00:00:00", partner_id: [1, "Customer"], team_id: false, opportunity_id: false, customer_source: false, amount_total: 1 }] : [];
  });
}
it("preserves existing customer suppression without a new Teams request", async () => {
  mocks.recentCustomer.mockReturnValue(true);
  mocks.search.mockResolvedValue([lead]);
  const response = await leads(request());
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ skippedDuplicateCustomer: 1, sent: 0 });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(mocks.mark).toHaveBeenCalledWith([lead.id]);
});
it("lead concurrent route calls send once and surface active uncertainty", async () => {
  init(); mocks.search.mockResolvedValue([lead]);
  const responses = await Promise.all([leads(request()), leads(request())]);
  expect(fetchMock).toHaveBeenCalledTimes(1); expect(responses.map(r => r.status).sort()).toEqual([200, 500]);
});
it("lead accepted then legacy batch failure does not resend", async () => {
  init(); mocks.search.mockResolvedValue([lead]); mocks.mark.mockImplementation(() => { throw new Error("batch failed"); });
  expect((await leads(request())).status).toBe(500);
  expect((await leads(request())).status).toBe(500); expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("lead missing storage sends nothing and marks nothing", async () => {
  mocks.search.mockResolvedValue([lead]); expect((await leads(request())).status).toBe(500);
  expect(fetchMock).not.toHaveBeenCalled(); expect(mocks.mark).not.toHaveBeenCalled();
});
it.each(["draft", "paid", "cancel"])("%s order route claims survive a batch failure", async event => {
  init(); orderSource(event); mocks.mark.mockImplementation(() => { throw new Error("batch failed"); });
  expect((await orders(request())).status).toBe(500);
  expect((await orders(request())).status).toBe(500); expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("draft claim blocks paid but permits a separate cancellation", async () => {
  init(); orderSource("draft"); expect((await orders(request())).status).toBe(200);
  orderSource("paid"); expect((await orders(request())).status).toBe(200);
  orderSource("cancel"); expect((await orders(request())).status).toBe(200);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it("lead timeout remains claimed across subsequent route invocations", async () => {
  init(); mocks.search.mockResolvedValue([lead]); fetchMock.mockRejectedValueOnce(new Error("timeout"));
  expect((await leads(request())).status).toBe(500);
  expect((await leads(request())).status).toBe(500);
  expect(fetchMock).toHaveBeenCalledTimes(1); expect(mocks.mark).not.toHaveBeenCalled();
});
it("distinct IDs send independently; login rotation does not replay", async () => {
  init(); mocks.search.mockResolvedValue([lead]); expect((await leads(request())).status).toBe(200);
  mocks.search.mockResolvedValue([{ ...lead, id: 2 }]); expect((await leads(request())).status).toBe(200);
  vi.stubEnv("ODOO_LOGIN", "other-account"); expect((await leads(request())).status).toBe(200);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it.each(["draft", "paid", "cancel"])("%s missing storage sends and marks nothing", async event => {
  orderSource(event); expect((await orders(request())).status).toBe(500);
  expect(fetchMock).not.toHaveBeenCalled(); expect(mocks.mark).not.toHaveBeenCalled();
});

it("successful legacy history is consulted before claim storage", async () => {
  mocks.leadIds.add(1); mocks.search.mockResolvedValue([lead]);
  expect((await leads(request())).status).toBe(200);
  mocks.draftIds.add(42); orderSource("draft");
  expect((await orders(request())).status).toBe(200);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("corrupt claim storage sends and marks nothing", async () => {
  init(); writeFileSync(path.join(dir, "data", "teams-notification-claims.sqlite"), "corrupt");
  mocks.search.mockResolvedValue([lead]); expect((await leads(request())).status).toBe(500);
  orderSource("paid"); expect((await orders(request())).status).toBe(500);
  expect(fetchMock).not.toHaveBeenCalled(); expect(mocks.mark).not.toHaveBeenCalled();
});

it("backfills accepted legacy history after a failed write, without a job-error loop", async () => {
  init(); mocks.search.mockResolvedValue([lead]);
  mocks.mark.mockImplementationOnce(() => { throw Error("legacy failure"); });
  expect((await leads(request())).status).toBe(500);
  const res = await leads(request());
  expect(res.status).toBe(200); expect(await res.json()).toMatchObject({ sent: 0, deduplicated: 1 });
  expect(fetchMock).toHaveBeenCalledTimes(1); expect(mocks.mark).toHaveBeenLastCalledWith([1]);
});

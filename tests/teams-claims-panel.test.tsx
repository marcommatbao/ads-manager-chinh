import { afterEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Static state fixtures: effects never run and fetch is forbidden.
const fixture = vi.hoisted(() => ({ locale: "vi", states: [] as unknown[], index: 0 }));
vi.mock("react", async importOriginal => ({
  ...await importOriginal<typeof import("react")>(),
  useState: () => [fixture.states[fixture.index++], vi.fn()],
}));
vi.mock("@/lib/i18n/client", () => ({ useLocale: () => fixture.locale }));
import { TeamsClaims } from "@/components/jobs/teams-claims";

const row = {
  key: "a".repeat(64), record_id: 42, event: "order_paid", state: "accepted", claimed_at: 1796083200000,
  accepted_at: 1796083201000, revision: 1, conclusion: "not_delivered",
  audit: [{ revision: 1, recorded_at: 1796083202000, conclusion: "not_delivered", reason: "channel_checked", evidence: "TICKET-42" }],
};
function render(data?: unknown, { busy = false, error = false, denied = false, offset = 0 } = {}) {
  fixture.index = 0;
  fixture.states = [offset, data, busy, error, denied, false, false];
  const fetch = vi.fn(() => { throw Error("Network forbidden"); });
  vi.stubGlobal("fetch", fetch);
  const html = renderToStaticMarkup(<TeamsClaims />);
  expect(fetch).not.toHaveBeenCalled();
  return html;
}
const ready = (rows = [row]) => ({ readiness: "ready", ledgerId: "fixture", counts: [{ state: "accepted", count: 201 }, { state: "claimed", count: 7 }], outcomes: [{ conclusion: "not_delivered", count: 3 }], rows });
afterEach(() => { vi.unstubAllGlobals(); fixture.locale = "vi"; });

it.each(["vi", "en"])("keeps totals visible and all evidence/forms inside native closed disclosures (%s)", locale => {
  fixture.locale = locale;
  const html = render(ready());
  const outer = html.indexOf("<details");
  expect(html.slice(0, outer)).toContain(": 201");
  expect(html.slice(0, outer)).toContain(": 7");
  expect(html.slice(0, outer)).toContain(": 3");
  const disclosures = [...html.matchAll(/<details\b([^>]*)>\s*<summary\b([^>]*)>([\s\S]*?)<\/summary>/g)];
  expect(disclosures).toHaveLength(2);
  for (const [, attrs, summaryAttrs] of disclosures) {
    expect(attrs).not.toMatch(/\bopen\b/);
    expect(summaryAttrs).not.toMatch(/tabindex|role=/i); // Browser supplies keyboard/open semantics.
    expect(summaryAttrs).toContain("focus-visible:");
  }
  expect(disclosures[0][3]).toContain(locale === "vi" ? "Lịch sử đối soát Teams (1 bản ghi trên trang)" : "Teams reconciliation history (1 records on this page)");
  expect(disclosures[1][3]).toContain("order_paid");
  expect(disclosures[1][3]).toContain("42");
  expect(disclosures[1][3]).toContain(locale === "vi" ? "chưa xác minh Teams" : "Teams delivery unverified");
  expect(html.indexOf('<form')).toBeGreaterThan(html.indexOf(disclosures[1][0]));
  expect(html).toContain("TICKET-42");
  expect(html).toContain('name="conclusion"');
  expect(html).toContain('name="reason"');
  expect(html).toContain('name="evidence"');
  expect(html).toContain('type="submit"');
  expect(html).not.toMatch(/\saria-expanded=/); // Native details owns state, including when opened.
});
it("preserves full page and pagination availability without clipping rows", () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ ...row, key: String(i), record_id: i }));
  const html = render(ready(rows), { offset: 100 });
  expect([...html.matchAll(/<form\b/g)]).toHaveLength(100);
  expect(html).toContain("100 bản ghi trên trang");
  expect([...html.matchAll(/<button\b([^>]*)>/g)].every(match => !/\sdisabled=/.test(match[1]))).toBe(true);
  expect(html).not.toMatch(/max-h-|overflow-hidden/);
});
it("keeps empty, loading, failure and first-use states accessible", () => {
  const empty = render(ready([]));
  expect(empty).toContain("Chưa có bản ghi.");
  const pageButtons = [...empty.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].filter(match => /Trang trước|Trang sau/.test(match[2]));
  expect(pageButtons).toHaveLength(2);
  expect(pageButtons.every(match => /\sdisabled=/.test(match[1]))).toBe(true);
  expect(render(undefined, { busy: true })).toContain('aria-busy="true"');
  expect(render(undefined, { busy: true })).toContain("Đang tải");
  expect(render(ready(), { error: true })).toContain('role="alert"');
  const firstUse = render({ readiness: "not_provisioned" });
  expect(firstUse).not.toContain("<details");
  expect(firstUse).toMatch(/type="checkbox"(?![^>]*checked)/);
  expect(firstUse).toMatch(/<button[^>]*disabled=""[^>]*>Khởi tạo/);
  expect(render(undefined, { denied: true })).toBe("");
});

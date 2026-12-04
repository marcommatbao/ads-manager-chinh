import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ cookie: "original", user: { id: "human", role: "super_admin", companies: ["MBC"], name: "Admin", email: "test@example.invalid" } as Record<string, unknown>, current: vi.fn(), decode: vi.fn(), resolve: vi.fn(), collect: vi.fn(), read: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => m.cookie ? { value: m.cookie } : undefined }) }));
vi.mock("../lib/auth", () => ({ getCurrentUser: m.current, decodeSessionToken: m.decode, resolveSession: m.resolve }));
vi.mock("node:fs", async original => ({ ...await original<object>(), readFileSync: m.read }));
vi.mock("../lib/automation/google-budget-evidence", () => ({ collectHumanBudget: m.collect }));
// Importing either dependency fails, even when the old coordinator DB is absent.
vi.mock("../lib/automation/human-approval", () => { throw new Error("COORDINATOR_IMPORT_FORBIDDEN"); });
vi.mock("../lib/automation/execution-coordinator", () => { throw new Error("COORDINATOR_IMPORT_FORBIDDEN"); });
vi.mock("../lib/team", () => { throw new Error("TEAM_INITIALIZATION_FORBIDDEN"); });
import { POST } from "../app/api/automation/budget-evidence/route";
const target = { company: "MBC", accountId: "1234567890", campaignId: "2" };
function evidence() { const now = Date.now(); return { budget: { ...target, provider: "google", budgetResource: "customers/1234567890/campaignBudgets/3", currency: "VND", moneyScale: 1000000, budgetMinor: 123456789, explicitlyShared: false, linkedCampaignIds: ["2"] }, provenance: `google-budget-micros-v1:${"a".repeat(64)}`, observedAt: new Date(now).toISOString(), expiresAt: new Date(now + 30000).toISOString() }; }
function request(body: unknown = target, headers: Record<string, string> = {}) { return new Request("https://ads.example/api/automation/budget-evidence", { method: "POST", headers: { host: "ads.example", origin: "https://ads.example", "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers }, body: JSON.stringify(body) }); }
beforeEach(() => { vi.resetAllMocks(); m.cookie = "original"; m.user = { id: "human", role: "super_admin", companies: ["MBC"], name: "Admin", email: "test@example.invalid" }; m.current.mockImplementation(async () => m.user); m.decode.mockImplementation(() => m.user); m.resolve.mockImplementation((_token, lookup) => lookup("human") ? m.user : null); m.read.mockReturnValue('[{"id":"human"}]'); m.collect.mockImplementation(async () => evidence()); });
afterEach(() => vi.useRealTimers());
it("returns only normalized exact micros without coordinator or mutation authority", async () => {
 const source = { ...evidence(), secret: "must not escape" }; m.collect.mockResolvedValue(source);
 const res = await POST(request()); expect(res.status).toBe(200); expect(res.headers.get("cache-control")).toBe("no-store");
 expect(await res.json()).toEqual({ budget: source.budget, provenance: source.provenance, observedAt: source.observedAt, expiresAt: source.expiresAt, executionAllowed: false, approvalGranted: false });
 expect(m.collect).toHaveBeenCalledExactlyOnceWith(target); expect(m.resolve).toHaveBeenCalledTimes(3); expect(m.resolve.mock.calls.every(c => c[0] === "original")).toBe(true);
 expect(m.read.mock.calls.every(c => String(c[0]).endsWith("data/team-members.json"))).toBe(true);
});
it.each(["missing", "invalid", "seo", "role", "password", "company"])("rejects %s auth without collecting", async kind => {
 if(kind === "missing") m.cookie = "";
 if(kind === "invalid") m.decode.mockReturnValue(null);
 if(kind === "seo") m.user.id = "seo_1";
 if(kind === "role") m.user.role = "admin";
 if(kind === "password") m.user.mustChangePassword = true;
 if(kind === "company") m.user.companies = ["MBI"];
 expect([401,403]).toContain((await POST(request())).status); expect(m.collect).not.toHaveBeenCalled();
});
const csrfHeaders: Record<string, string>[] = [{ origin: "https://evil.example" }, { host: "other.example" }, { "sec-fetch-site": "cross-site" }, { "content-type": "text/plain" }, { origin: "null" }];
it.each(csrfHeaders)("rejects CSRF %j", async headers => { expect((await POST(request(target, headers))).status).toBe(403); expect(m.collect).not.toHaveBeenCalled(); });
it.each([{ ...target, execute: true }, { ...target, company: "unknown" }, { ...target, accountId: "01" }, { ...target, campaignId: "1 OR 1=1" }, { ...target, moneyScale: 1 }, null])("rejects forged input %j", async body => { expect([400,403]).toContain((await POST(request(body))).status); expect(m.collect).not.toHaveBeenCalled(); });
it.each(["revoked", "company", "subject", "cookie", "originalSession"])("discards evidence on %s change", async kind => {
 m.collect.mockImplementation(async () => { if(kind === "revoked") m.resolve.mockReturnValue(null); if(kind === "company") m.user = { ...m.user, companies: [] }; if(kind === "subject") m.user = { ...m.user, id: "other" }; if(kind === "cookie") m.cookie = "replacement-for-same-user"; if(kind === "originalSession") m.resolve.mockReturnValue(null); return evidence(); });
 const res = await POST(request()); expect([401,403]).toContain(res.status); expect(await res.json()).not.toHaveProperty("budget");
});
it("rejects revoked original session before collector", async () => { m.resolve.mockReturnValue(null); expect((await POST(request())).status).toBe(401); expect(m.collect).not.toHaveBeenCalled(); });
it("bounds streaming bytes without trusting content length", async () => { expect((await POST(request({ ...target, padding: "x".repeat(8192) }, { "content-length": "1" }))).status).toBe(413); expect(m.collect).not.toHaveBeenCalled(); });
it("times out total body read, cancels without awaiting late cancellation, releases lock", async () => {
 vi.useFakeTimers(); const cancel = vi.fn(() => new Promise<void>(() => {}));
 const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('{')); }, cancel });
 const req = request(); Object.defineProperty(req, "body", { value: stream });
 const pending = POST(req); await vi.advanceTimersByTimeAsync(5001);
 const res = await pending; expect(res.status).toBe(504); expect(await res.json()).toEqual({ error: "BODY_READ_TIMEOUT" }); expect(cancel).toHaveBeenCalledOnce(); expect(stream.locked).toBe(false); expect(m.collect).not.toHaveBeenCalled();
});
it.each(["SOURCE_READ_TIMEOUT", "provider secret /private/path token=secret"])("sanitizes collector failure %s", async message => { m.collect.mockRejectedValue(new Error(message)); const res = await POST(request()); expect(res.status).toBe(message === "SOURCE_READ_TIMEOUT" ? 504 : 503); expect(await res.json()).toEqual({ error: message === "SOURCE_READ_TIMEOUT" ? message : "EVIDENCE_UNAVAILABLE" }); });
it("rejects malformed JSON and expired evidence", async () => { const req = request(); Object.defineProperty(req, "body", { value: new Blob(['{']).stream() }); expect((await POST(req)).status).toBe(400); expect(m.collect).not.toHaveBeenCalled(); m.collect.mockResolvedValue({ ...evidence(), expiresAt: new Date(0).toISOString() }); expect((await POST(request())).status).toBe(503); });
it("has no coordinator dependency in handler source", async () => { const fs = await vi.importActual<typeof import("node:fs")>("node:fs"); const source = fs.readFileSync("app/api/automation/budget-evidence/route.ts", "utf8"); expect(source).not.toMatch(/from\s+["'][^"']*(?:human-approval|execution-coordinator|bounded-execution)["']/); expect(readFileSync).toBe(m.read); });

it("fails closed on missing member storage without initializing it", async () => { m.read.mockImplementation(() => { throw new Error("ENOENT private path"); }); const res = await POST(request()); expect(res.status).toBe(503); expect(await res.json()).toEqual({ error: "EVIDENCE_UNAVAILABLE" }); expect(m.collect).not.toHaveBeenCalled(); expect(m.current).not.toHaveBeenCalled(); });

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const auth = vi.hoisted(() => ({ user: null as null | { id: string; role: string; mustChangePassword?: boolean } }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => auth.user }));
import { GET, POST } from "@/app/api/settings/notifications/claims/route";
import { TeamsNotificationClaims, teamsClaimsFile } from "@/lib/teams-notification-claim";
let dir: string;
const post = (body: unknown, origin: string | null = "https://app.invalid") => POST(new Request("https://app.invalid/api/settings/notifications/claims", { method: "POST", headers: { "content-type": "application/json", ...(origin ? { origin } : {}) }, body: JSON.stringify(body) }));
const bootstrap = { operation: "provision", confirmation: "FIRST_USE_PERSISTENT_VOLUME" };
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "teams-admin-")); mkdirSync(path.join(dir, "data")); vi.spyOn(process, "cwd").mockReturnValue(dir); auth.user = { id: "admin-id", role: "super_admin" }; vi.stubGlobal("fetch", vi.fn(() => { throw Error("network forbidden"); })); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }); });
it("denies no-session, non-super-admin and password-change sessions for reads and mutations", async () => {
  for (const user of [null, { id: "user", role: "admin" }, { id: "user", role: "super_admin", mustChangePassword: true }]) {
    auth.user = user;
    expect([401,403]).toContain((await GET()).status); expect([401,403]).toContain((await post(bootstrap)).status);
  }
});
it("requires same-origin JSON POST and explicitly provisions once without network", async () => {
  expect(await (await GET()).json()).toMatchObject({ readiness: "not_provisioned" });
  expect((await GET(new Request("https://app.invalid/api?offset=-1"))).status).toBe(400);
  expect((await post(bootstrap, null)).status).toBe(403);
  expect((await post(bootstrap, "https://evil.invalid")).status).toBe(403);
  expect((await post({ operation: "provision" })).status).toBe(400);
  const legacy = path.join(dir, "data", "orders-notified.json");
  const legacyBytes = JSON.stringify({ notifiedDraftIds: [1], backlogSilencedAt: "unchanged" });
  writeFileSync(legacy, legacyBytes);
  expect((await post(bootstrap)).status).toBe(200);
  expect(readFileSync(legacy, "utf8")).toBe(legacyBytes);
  expect((await post(bootstrap)).status).toBe(409);
  expect(fetch).not.toHaveBeenCalled();
});
it("accepts actual browser Host despite standalone bind-host normalization, not forwarded spoofing", async () => {
  const request = (origin: string) => new Request("http://localhost:3000/api/settings/notifications/claims", {
    method: "POST", headers: { host: "app.invalid", origin, "content-type": "application/json", "sec-fetch-site": "same-origin", "x-forwarded-host": "evil.invalid" }, body: JSON.stringify(bootstrap),
  });
  expect((await POST(request("https://evil.invalid"))).status).toBe(403);
  expect((await POST(request("https://app.invalid"))).status).toBe(200);
  expect(fetch).not.toHaveBeenCalled();
});
it("records authenticated audit, rejects invalid and stale requests, exposes only redacted metadata", async () => {
  await post(bootstrap);
  const store = new TeamsNotificationClaims(teamsClaimsFile()); const key = "b".repeat(64);
  try { await store.send(key, "lead", async () => {}); } finally { store.close(); }
  const data = await (await GET()).json();
  const body = { key, ledgerId: data.ledgerId, expectedState: "accepted", expectedRevision: 0, conclusion: "delivered", reason: "channel_checked", evidence: "CASE-123" };
  expect((await post({ ...body, evidence: "bad\nref" })).status).toBe(400);
  expect((await post({ ...body, expectedState: "claimed" })).status).toBe(409);
  expect((await post(body)).status).toBe(200); expect((await post(body)).status).toBe(409);
  expect((await post({ ...body, unknown: true })).status).toBe(400);
  const listed = await (await GET()).json();
  expect(listed.rows[0].audit).toHaveLength(1);
  expect(JSON.stringify(listed)).not.toMatch(/admin-id|webhook|password|phone/);
  expect(fetch).not.toHaveBeenCalled();
});

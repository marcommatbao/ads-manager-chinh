import { afterEach, beforeEach, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const mocks = vi.hoisted(() => ({ api: vi.fn(), customer: vi.fn(), query: vi.fn(async () => []) }));
vi.mock("google-ads-api", () => ({ GoogleAdsApi: class { constructor(options: unknown) { mocks.api(options); } Customer(options: unknown) { mocks.customer(options); return { query: mocks.query }; } } }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: "admin" }) }));
vi.mock("@/lib/settings/guards", () => ({ guardViewCredentials: () => null }));
vi.mock("@/lib/companies", () => ({ companyIds: () => ["NEWCO"], companyDef: () => ({ envSuffix: "NEW" }) }));
vi.mock("@/lib/google-ads-client", async () => ({ googleDevToken: () => undefined }));
let dir: string;
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "google-test-route-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  fs.mkdirSync(path.join(dir, "data"));
  vi.stubEnv("GOOGLE_ADS_CLIENT_ID", "stale-env");
  vi.stubEnv("GOOGLE_ADS_CLIENT_SECRET", "stale-env");
  vi.stubEnv("GOOGLE_ADS_REFRESH_TOKEN", "stale-env");
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); fs.rmSync(dir, { recursive: true, force: true }); });
it("tests the saved OAuth pair and dynamic company instead of conflicting env", async () => {
  fs.writeFileSync(path.join(dir, "data/google-settings.json"), JSON.stringify({ clientId: "saved-client", clientSecret: "saved-secret", refreshToken: "saved-refresh", customerIds: { NEWCO: "1234567890" } }));
  const route = await import("@/app/api/settings/google/test/route");
  const res = await route.GET(new Request("http://localhost/api/settings/google/test") as never);
  expect((await res.json()).ok).toBe(true);
  expect(mocks.api).toHaveBeenCalledWith({ client_id: "saved-client", client_secret: "saved-secret", developer_token: undefined });
  expect(mocks.customer).toHaveBeenCalledWith({ customer_id: "1234567890", refresh_token: "saved-refresh" });
});
it("blocks corrupt storage before attempting any provider calls", async () => {
  fs.writeFileSync(path.join(dir, "data/google-settings.json"), "{broken");
  const route = await import("@/app/api/settings/google/test/route");
  const res = await route.GET(new Request("http://localhost/api/settings/google/test") as never);
  expect(res.status).toBe(503);
  expect(mocks.api).not.toHaveBeenCalled();
});

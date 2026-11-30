import { afterEach, beforeEach, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applySaved } from "@/lib/settings/saved-credentials";
import { effectiveGoogleEnv, saveGoogleCredentials, readGoogleCredentials } from "@/lib/settings/google-credentials";
vi.mock("@/lib/companies", () => ({ companyDef: (co: string) => ({ envSuffix: co === "NEWCO" ? "NEW" : co }) }));
const dirs: string[] = [];
beforeEach(() => {
  for (const name of ["DEVELOPER_TOKEN", "CLIENT_ID", "CLIENT_SECRET", "REFRESH_TOKEN", "CUSTOMER_ID_MBC", "CUSTOMER_ID_MBI", "LOGIN_CUSTOMER_ID"]) {
    vi.stubEnv(`GOOGLE_ADS_${name}`, undefined);
  }
});
afterEach(() => { vi.unstubAllEnvs(); for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const file = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "google-admin-")); dirs.push(dir); return path.join(dir, "google.json"); };
it("leaves Google bootstrap and unrelated providers env-first while Meta is settings-first", () => {
  const env = { GOOGLE_ADS_CLIENT_ID: "bootstrap", META_ACCESS_TOKEN: "infra-meta", GEMINI_API_KEY: "infra-ai" };
  applySaved({ "meta-settings.json": { accessToken: "saved-meta" }, "gemini-settings.json": { apiKey: "saved-ai" } }, env, co => co);
  expect(env).toEqual({ GOOGLE_ADS_CLIENT_ID: "bootstrap", META_ACCESS_TOKEN: "saved-meta", GEMINI_API_KEY: "infra-ai" });
  vi.stubEnv("GOOGLE_ADS_CLIENT_ID", "bootstrap");
  expect(effectiveGoogleEnv(file()).GOOGLE_ADS_CLIENT_ID).toBe("bootstrap");
});
it.each([null, [], { refreshToken: 12 }, { customerIds: { NEWCO: "bad" } }])("invalid saved Google blocks stale env without affecting Meta: %j", raw => {
  const env = { GOOGLE_ADS_CLIENT_ID: "stale", GOOGLE_ADS_REFRESH_TOKEN: "stale", META_ACCESS_TOKEN: "meta" };
  applySaved({ "google-settings.json": raw }, env, co => co);
  expect(env).toEqual({ META_ACCESS_TOKEN: "meta" });
  const target = file(); fs.writeFileSync(target, JSON.stringify(raw));
  expect(() => effectiveGoogleEnv(target)).toThrow();
});
it("saved omissions suppress bootstrap while aliases and dynamic suffixes reload", () => {
  const env: Record<string, string | undefined> = { GOOGLE_ADS_CLIENT_SECRET: "stale", META_ACCESS_TOKEN: "meta" };
  applySaved({ "google-settings.json": { customerIdMbc: "1234567890", customerIds: { NEWCO: "2345678901" } } }, env, co => co === "NEWCO" ? "NEW" : co);
  expect(env).toEqual({ META_ACCESS_TOKEN: "meta", GOOGLE_ADS_CUSTOMER_ID_MBC: "1234567890", GOOGLE_ADS_CUSTOMER_ID_NEW: "2345678901" });
});
it("first save snapshots bootstrap; later omitted fields never refill from env", async () => {
  const target = file();
  vi.stubEnv("DATA_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("GOOGLE_ADS_CLIENT_ID", "bootstrap-client");
  vi.stubEnv("GOOGLE_ADS_CLIENT_SECRET", "bootstrap-secret");
  await saveGoogleCredentials(target, { refreshToken: "admin-refresh" }, co => co);
  expect(readGoogleCredentials(target)).toMatchObject({ clientId: "bootstrap-client", clientSecret: "bootstrap-secret", refreshToken: "admin-refresh" });
  vi.stubEnv("GOOGLE_ADS_CLIENT_ID", "stale-client");
  await saveGoogleCredentials(target, { refreshToken: "admin-second" }, co => co);
  expect(effectiveGoogleEnv(target).GOOGLE_ADS_CLIENT_ID).toBe("bootstrap-client");
  expect(fs.readFileSync(target, "utf8")).not.toContain("bootstrap-secret");
});

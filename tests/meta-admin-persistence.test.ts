import { afterEach, beforeEach, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ audit: vi.fn(), user: vi.fn(async () => ({ id: "admin" })) }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/settings/guards", () => ({ guardViewCredentials: () => null, guardEditCredentials: () => null }));
vi.mock("@/lib/settings/audit", () => ({ writeAuditEntry: mocks.audit }));
vi.mock("@/lib/companies", () => ({ companyIds: () => [], companyLabel: (id: string) => id }));
let dir: string;
let file: string;
const fields = ["accessToken", "appSecret"] as const;
const request = (body: unknown) => new Request("http://localhost/api/settings/meta", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
}) as never;

beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks();
  delete (globalThis as { __adsSettingsEnv?: Set<string> }).__adsSettingsEnv;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meta-admin-"));
  file = path.join(dir, "data/meta-settings.json");
  fs.mkdirSync(path.dirname(file));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  vi.stubEnv("DATA_ENCRYPTION_KEY", Buffer.alloc(32, 1).toString("base64"));
  vi.stubEnv("META_ACCESS_TOKEN", "old-infra-token");
  vi.stubEnv("META_APP_SECRET", "unchanged-infra-secret");
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Provider calls forbidden"); }));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals();
  delete (globalThis as { __adsSettingsEnv?: Set<string> }).__adsSettingsEnv;
  fs.rmSync(dir, { recursive: true, force: true });
});
async function seed() {
  const crypto = await import("@/lib/crypto/data-encryption");
  fs.writeFileSync(file, JSON.stringify(crypto.encryptFields({ accessToken: "previous-token", appSecret: "saved-secret" }, fields)));
  return fs.readFileSync(file, "utf8");
}

it("persists encrypted before applying a trimmed token; reloads and reports configuration, not authentication", async () => {
  await seed();
  const route = await import("@/app/api/settings/meta/route");
  const res = await route.POST(request({ accessToken: "  replacement-token  " }));
  expect(await res.json()).toMatchObject({ ok: true, persisted: true, source: "settings", restartConflict: true, authentication: "not_verified" });
  expect(process.env.META_ACCESS_TOKEN).toBe("replacement-token");
  expect(process.env.META_APP_SECRET).toBe("unchanged-infra-secret");
  expect((await import("@/lib/settings/env-origin")).isFromSettings("META_ACCESS_TOKEN")).toBe(true);
  const disk = fs.readFileSync(file, "utf8");
  expect(disk).not.toContain("replacement-token");
  expect(disk).not.toContain("saved-secret");
  vi.resetModules();
  const crypto = await import("@/lib/crypto/data-encryption");
  expect(crypto.decryptFields(JSON.parse(disk), fields)).toMatchObject({ accessToken: "replacement-token", appSecret: "saved-secret" });
  const get = await route.GET();
  const body = await get.json();
  expect(body).toMatchObject({ configured: true, authentication: "not_verified", connected: { accessToken: true } });
  expect(JSON.stringify(body)).not.toContain("replacement-token");
  expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain("replacement-token");
});

it("rename failure preserves the previous encrypted file and runtime without auditing success or logging secrets", async () => {
  const previous = await seed();
  const route = await import("@/app/api/settings/meta/route");
  vi.spyOn(fs, "renameSync").mockImplementation(() => { throw new Error("replacement-token"); });
  const warn = vi.spyOn(console, "warn");
  const res = await route.POST(request({ accessToken: "replacement-token" }));
  expect(res.status).toBe(500);
  expect(await res.json()).toMatchObject({ ok: false });
  expect(fs.readFileSync(file, "utf8")).toBe(previous);
  expect(process.env.META_ACCESS_TOKEN).toBe("old-infra-token");
  expect(mocks.audit).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
});

it.each(["wrong-key", "corrupt", "encryption-failure"])("%s fails closed and preserves file/runtime", async (failure) => {
  let previous = await seed();
  if (failure === "wrong-key") vi.stubEnv("DATA_ENCRYPTION_KEY", Buffer.alloc(32, 2).toString("base64"));
  if (failure === "corrupt") { previous = "{broken"; fs.writeFileSync(file, previous); }
  if (failure === "encryption-failure") {
    previous = JSON.stringify({ accessToken: "legacy-token" }); fs.writeFileSync(file, previous);
    vi.stubEnv("DATA_ENCRYPTION_KEY", "invalid");
  }
  vi.resetModules();
  const route = await import("@/app/api/settings/meta/route");
  const res = await route.POST(request({ accessToken: "replacement-token" }));
  expect(res.status).toBe(500);
  expect(await res.json()).toMatchObject({ ok: false });
  expect(fs.readFileSync(file, "utf8")).toBe(previous);
  expect(process.env.META_ACCESS_TOKEN).toBe("old-infra-token");
  expect(mocks.audit).not.toHaveBeenCalled();
});

it.each([null, 42, "", "   ", "bad token"])("rejects invalid token %j", async (accessToken) => {
  const route = await import("@/app/api/settings/meta/route");
  expect((await route.POST(request({ accessToken }))).status).toBe(400);
  expect(fs.existsSync(file)).toBe(false);
  expect(process.env.META_ACCESS_TOKEN).toBe("old-infra-token");
});

it("masked echo is a no-op and keeps existing connected metadata", async () => {
  const previous = await seed();
  const route = await import("@/app/api/settings/meta/route");
  expect(await (await route.POST(request({ accessToken: " old-****oken " }))).json()).toMatchObject({ ok: true, persisted: false });
  expect(fs.readFileSync(file, "utf8")).toBe(previous);
  expect(await (await route.GET()).json()).toMatchObject({ source: "environment", restartConflict: true, connected: { accessToken: true } });
});

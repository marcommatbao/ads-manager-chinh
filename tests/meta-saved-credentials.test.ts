import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("DATA_ENCRYPTION_KEY", Buffer.alloc(32, 3).toString("base64"));
});
afterEach(() => vi.unstubAllEnvs());

const infrastructure = () => ({
  META_ACCESS_TOKEN: "infra-token", META_AD_ACCOUNT_ID: "9999",
  META_APP_ID: "8888", META_APP_SECRET: "infra-secret",
});

it("decrypted saved Meta fields override matching env fields without changing unrelated providers", async () => {
  const { encryptFields } = await import("@/lib/crypto/data-encryption");
  const { applySaved } = await import("@/lib/settings/saved-credentials");
  const env = { ...infrastructure(), GEMINI_API_KEY: "infra-ai", TELEGRAM_BOT_TOKEN: "infra-bot", ODOO_PASSWORD: "infra-password" };
  const saved = encryptFields({ accessToken: " new-token ", adAccountId: "act_1234", appId: "5678", appSecret: "new-secret" }, ["accessToken", "appSecret"]);
  expect(applySaved({
    "meta-settings.json": saved, "gemini-settings.json": { apiKey: "saved-ai" },
    "telegram-settings.json": { botToken: "saved-bot" }, "odoo-settings.json": { password: "saved-password" },
  }, env, co => co)).toEqual(["META_ACCESS_TOKEN", "META_AD_ACCOUNT_ID", "META_APP_ID", "META_APP_SECRET"]);
  expect(env).toEqual({ META_ACCESS_TOKEN: "new-token", META_AD_ACCOUNT_ID: "act_1234", META_APP_ID: "5678", META_APP_SECRET: "new-secret",
    GEMINI_API_KEY: "infra-ai", TELEGRAM_BOT_TOKEN: "infra-bot", ODOO_PASSWORD: "infra-password" });
});

it("missing settings and omitted fields preserve infrastructure fallback", async () => {
  const { applySaved } = await import("@/lib/settings/saved-credentials");
  const env = infrastructure();
  expect(applySaved({}, env, co => co)).toEqual([]);
  expect(env).toEqual(infrastructure());
  applySaved({ "meta-settings.json": { accessToken: "new-token" } }, env, co => co);
  expect(env).toEqual({ ...infrastructure(), META_ACCESS_TOKEN: "new-token" });
});

it.each([null, [], "bad", { accessToken: {} }, { accessToken: "****" }, { accessToken: "[object Object]" },
  { accessToken: " " }, { accessToken: "bad token" }, { accessToken: "new-token", adAccountId: {} },
  { accessToken: "new-token", adAccountId: "bad" }, { accessToken: "new-token", appSecret: "****" },
  { accessToken: { __enc: true, iv: "bad", tag: "bad", data: "bad" }, adAccountId: "1234" },
])("invalid snapshots never inject junk or partially replace token/account: %j", async raw => {
  const { applySaved } = await import("@/lib/settings/saved-credentials");
  const env = infrastructure();
  expect(applySaved({ "meta-settings.json": raw }, env, co => co)).toEqual([]);
  expect(env).toEqual(infrastructure());
  const empty = {};
  expect(applySaved({ "meta-settings.json": raw }, empty, co => co)).toEqual([]);
  expect(empty).toEqual({});
});

it("wrong decryption key leaves the entire infrastructure token/account pair intact", async () => {
  const { encryptFields } = await import("@/lib/crypto/data-encryption");
  const saved = encryptFields({ accessToken: "new-token", adAccountId: "1234" }, ["accessToken"]);
  vi.stubEnv("DATA_ENCRYPTION_KEY", Buffer.alloc(32, 4).toString("base64"));
  vi.resetModules();
  const { applySaved } = await import("@/lib/settings/saved-credentials");
  const env = infrastructure();
  expect(applySaved({ "meta-settings.json": saved }, env, co => co)).toEqual([]);
  expect(env).toEqual(infrastructure());
});

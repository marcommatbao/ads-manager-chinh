import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({ user: vi.fn(), guard: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/settings/guards", () => ({ guardViewCredentials: mocks.guard }));
import * as route from "@/app/api/settings/meta/test/route";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const account = { id: "act_123", account_id: "123", account_status: 1, currency: "USD" };
const request = (body: unknown = { token: "body-secret", adAccountId: "123" }) => new NextRequest("http://localhost/api/settings/meta/test", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
const post = async (body?: unknown) => (await route.POST(request(body))).json();

describe("Meta test connection handler", () => {
  beforeEach(() => {
    vi.stubEnv("META_ACCESS_TOKEN", "stored-secret");
    vi.stubEnv("META_AD_ACCOUNT_ID", "123");
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.user.mockResolvedValue({ id: "local", role: "super_admin" });
    mocks.guard.mockReturnValue(null);
  });
  afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

  it("fails when /me succeeds but account access fails, without leaking provider details", async () => {
    mocks.fetch.mockResolvedValueOnce(json({ id: "456" })).mockResolvedValueOnce(json({ error: { code: 100, message: "Private Person body-secret" } }, 403));
    const result = await post();
    expect(result).toMatchObject({ ok: false, configured: true, authenticated: true, accountVerified: false, kind: "provider_error" });
    expect(JSON.stringify(result)).not.toMatch(/Private|Person|body-secret/);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it("requires the exact account and returns status/currency proof using only GET provider reads", async () => {
    mocks.fetch.mockResolvedValueOnce(json({ id: "456", name: "Private Person" })).mockResolvedValueOnce(json(account));
    expect(await post()).toMatchObject({ ok: true, authenticated: true, accountVerified: true, accountId: "act_123", accountStatus: 1, currency: "USD", userName: "", accountName: "" });
    for (const [url, options] of mocks.fetch.mock.calls) {
      expect(url).not.toContain("secret");
      expect(options).toMatchObject({ method: "GET", headers: { Authorization: "Bearer body-secret" }, cache: "no-store", redirect: "error" });
      expect(options.signal).toBeInstanceOf(AbortSignal);
    }
    expect(route).not.toHaveProperty("PUT");
    expect(route).not.toHaveProperty("PATCH");
    expect(route).not.toHaveProperty("DELETE");
  });

  it.each([
    { ...account, id: "act_999" }, { ...account, account_id: "999" },
    { account_status: 1, currency: "USD" }, { ...account, currency: undefined },
    { ...account, account_status: undefined },
  ])("rejects missing or mismatched account proof: %j", async (data) => {
    mocks.fetch.mockResolvedValueOnce(json({ id: "456" })).mockResolvedValueOnce(json(data));
    expect(await post()).toMatchObject({ ok: false, accountVerified: false, authenticated: true });
  });

  it.each(["123/insights", "https://evil.test", "act_12?x=1", "-123", 123])("rejects invalid account %s before IO", async (adAccountId) => {
    expect(await post({ token: "secret", adAccountId })).toMatchObject({ ok: false, kind: "invalid_account" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each([
    [190, 460, "authentication"], [460, undefined, "authentication"], [4, undefined, "rate_limited"],
  ])("classifies Meta code %s safely", async (code, subcode, kind) => {
    mocks.fetch.mockResolvedValue(json({ error: { code, error_subcode: subcode, message: "Private Person stored-secret" } }, 400));
    const result = await post();
    expect(result).toMatchObject({ ok: false, authenticated: false, kind });
    expect(JSON.stringify(result)).not.toMatch(/Private|stored-secret/);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([401, 429, 500])("rejects non-ok HTTP %s even with identity data", async (status) => {
    mocks.fetch.mockResolvedValue(json({ id: "456" }, status));
    expect(await post()).toMatchObject({ ok: false, authenticated: false });
  });

  it("sanitizes bad JSON and network errors", async () => {
    mocks.fetch.mockResolvedValueOnce(new Response("private secret", { status: 502 }));
    expect(await post()).toMatchObject({ ok: false, kind: "invalid_response" });
    mocks.fetch.mockRejectedValueOnce(new Error("private secret"));
    const result = await post();
    expect(result).toMatchObject({ ok: false, kind: "network" });
    expect(JSON.stringify(result)).not.toContain("private secret");
  });

  it.each([null, { mustChangePassword: true }])("denies unauthenticated/password-change sessions before body or provider IO", async (user) => {
    mocks.user.mockResolvedValue(user);
    const req = request();
    const read = vi.spyOn(req, "json");
    expect((await route.POST(req)).status).toBe(user ? 403 : 401);
    expect(read).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("honors credential guard before IO", async () => {
    mocks.guard.mockReturnValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    expect((await route.POST(request())).status).toBe(403);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("uses the saved token for masked placeholders and ignores GET query credentials/account", async () => {
    mocks.fetch.mockImplementation(async (url: string) => json(url.includes("/me?") ? { id: "456" } : account));
    expect(await post({ token: "abcd****wxyz", adAccountId: "123" })).toMatchObject({ ok: true });
    expect(await (await route.GET(new NextRequest("http://localhost/api/settings/meta/test?token=url-secret&adAccountId=999"))).json()).toMatchObject({ ok: true, accountId: "act_123" });
    for (const [url, options] of mocks.fetch.mock.calls) {
      expect(url).not.toMatch(/url-secret|999|access_token/);
      expect(options.headers.Authorization).toBe("Bearer stored-secret");
    }
  });

  it("does not confuse configured with authenticated or succeed without account configuration", async () => {
    vi.stubEnv("META_AD_ACCOUNT_ID", "");
    expect(await post({})).toMatchObject({ ok: false, configured: true, authenticated: false, kind: "account_not_configured" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("aborts after 8 seconds without retry", async () => {
    vi.useFakeTimers();
    mocks.fetch.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("private timeout")), { once: true });
    }));
    const result = post();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await result).toMatchObject({ ok: false, kind: "timeout" });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });
});

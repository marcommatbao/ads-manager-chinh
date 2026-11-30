import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/mcp/store", () => ({ readSettings: vi.fn(), writesToday: vi.fn() }))
vi.mock("@/lib/campaigns/mutations", () => ({ readMetaNodeState: vi.fn() }))
vi.mock("@/lib/google-ads-client", () => ({ getGoogleAdsCustomer: vi.fn(), GOOGLE_CUSTOMER_IDS: {} }))
import { providerReadError } from "@/lib/mcp/readiness"
import { checkMeta } from "@/lib/connectors/checks/meta"
import { classifyMetaAuthError } from "@/lib/meta/auth-error"

const planted = "planted-token private@example.invalid private-account-name"
const diagnostic = (value: unknown) => JSON.parse(providerReadError(value).message)
const safe = (value: unknown) => {
  for (const secret of planted.split(" ")) expect(JSON.stringify(value)).not.toContain(secret)
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe("structured Meta session diagnostics", () => {
  it.each([
    { code: 190, error_subcode: 460 },
    { error: { code: "190", error_subcode: "460" } },
    { response: { data: { error: { code: 190, error_subcode: 460 } } } },
  ])("recognizes documented envelopes without returning payloads", shape => {
    const result = diagnostic({ ...shape, message: planted, config: { token: planted } })
    expect(result).toMatchObject({ code: "session_invalidated", action: "reconnect_required", retryAfterSeconds: null })
    safe(result)
  })
  it.each([undefined, 463, 467, 459])("keeps other code190 subcodes generic: %s", error_subcode => {
    expect(diagnostic({ error: { code: 190, error_subcode, message: planted } }).code).toBe("auth_error")
  })
  it("does not infer auth from arbitrary messages/config/request", () => {
    const value = { message: "code190 error_subcode460 " + planted, request: { error: { code: 190, error_subcode: 460 } }, config: { code: 190, error_subcode: 460 } }
    expect(classifyMetaAuthError(value)).toBeNull()
    expect(diagnostic(value).code).toBe("unknown")
    safe(diagnostic(value))
  })
  it("keeps structured auth ahead of misleading rate-limit text; preserves 613", () => {
    expect(diagnostic({ error: { code: 190, error_subcode: 460 }, message: "(#613) " + planted }).code).toBe("session_invalidated")
    for (const value of [{ error: { code: 613, error_subcode: 460 } }, { response: { data: { error: { code: 613 } } } }, new Error("(#613) " + planted)]) {
      const result = diagnostic(value)
      expect(result).toMatchObject({ code: "rate_limit", providerCode: 613, retryAfterSeconds: null })
      safe(result)
    }
  })
})

describe("real checkMeta with isolated fake fetch", () => {
  function setup(body: unknown, status = 400) {
    vi.stubEnv("META_ACCESS_TOKEN", planted)
    vi.stubEnv("META_AD_ACCOUNT_ID", "123456")
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }))
    vi.stubGlobal("fetch", fetcher)
    return fetcher
  }
  it("uses header auth and reports invalidated session once without retry", async () => {
    const fetcher = setup({ error: { code: 190, error_subcode: 460, message: planted }, name: planted })
    const result = await checkMeta()
    expect(result).toMatchObject({ status: "auth_error", failureReason: "session_invalidated", note: expect.stringContaining("reconnect_required") })
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0]
    expect(String(url)).not.toContain("access_token")
    expect(String(url)).not.toContain(planted)
    expect(init.headers.Authorization).toBe(`Bearer ${planted}`)
    safe(result)
  })
  it.each([
    [{ error: { code: 190, error_subcode: 463, message: planted } }, 400, "auth_error", "auth"],
    [{ error: { code: 613, error_subcode: 460, message: planted } }, 400, "service_error", "rate_limit"],
    [{ error: { message: planted } }, 500, "service_error", "server_error"],
    [{ id: "act_other", name: planted }, 200, "service_error", "unknown"],
  ])("sanitizes failure responses", async (body, status, expected, category) => {
    const fetcher = setup(body, status)
    const result = await checkMeta()
    expect(result).toMatchObject({ ok: false, status: expected, failureCategory: category })
    expect(fetcher).toHaveBeenCalledTimes(1)
    safe(result)
  })
  it("does not expose account payload on success", async () => {
    setup({ id: "act_123456", name: planted }, 200)
    const result = await checkMeta()
    expect(result.ok).toBe(true)
    safe(result)
  })
  it("sanitizes thrown transport errors", async () => {
    const fetcher = setup({})
    fetcher.mockRejectedValueOnce(new Error(planted))
    const result = await checkMeta()
    expect(result.ok).toBe(false)
    safe(result)
  })
  it("keeps missing configuration separate without fetching", async () => {
    const fetcher = setup({})
    vi.stubEnv("META_ACCESS_TOKEN", "")
    expect(await checkMeta()).toMatchObject({ status: "missing_config", failureCategory: "invalid_config" })
    expect(fetcher).not.toHaveBeenCalled()
  })
})

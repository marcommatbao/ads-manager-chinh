import { beforeEach, describe, expect, it, vi } from "vitest"
import type { McpContext } from "@/lib/mcp/auth"

const m = vi.hoisted(() => ({ query: vi.fn(), mutate: vi.fn(), state: vi.fn() }))
vi.mock("@/lib/mcp/store", () => ({ readSettings: vi.fn(), writesToday: vi.fn() }))
vi.mock("@/lib/campaigns/mutations", async original => ({ ...await original<typeof import("@/lib/campaigns/mutations")>(), readMetaNodeState: m.state }))
vi.mock("@/lib/google-ads-client", () => ({ getGoogleAdsCustomer: () => ({ query: m.query, mutateResources: m.mutate }), GOOGLE_CUSTOMER_IDS: { MBC: "1234567890" } }))
import { entityState, providerReadError } from "@/lib/mcp/readiness"

const secrets = ["planted-token", "planted-client-secret", "planted-client-id", "private@example.invalid"]
const privatePayload = secrets.join(" ")
const diagnostic = (error: unknown) => JSON.parse(providerReadError(error).message)
beforeEach(() => { vi.clearAllMocks() })

describe("safe provider read diagnostics", () => {
  it.each([
    [{ response: { status: 400, data: { error: "invalid_client" } } }, "invalid_client"],
    [{ response: { status: 400, data: { error: "invalid_grant" } } }, "invalid_grant"],
    [{ error: { code: "invalid_client" } }, "invalid_client"],
    [{ response: { data: { error: { code: 403, status: "PERMISSION_DENIED" } } } }, "permission_denied"],
    [{ errors: [{ error_code: { authorization_error: "USER_PERMISSION_DENIED" } }] }, "permission_denied"],
    [{ response: { data: { errors: [{ errorCode: { authorizationError: "USER_PERMISSION_DENIED" } }] } } }, "permission_denied"],
    [{ code: 7 }, "permission_denied"],
    [{ status: 403 }, "permission_denied"],
    [{ code: "PERMISSION_DENIED" }, "permission_denied"],
    [{ code: 401 }, "unknown"],
    [{ response: { data: { error: "unrecognized_provider_code" } } }, "unknown"],
    [{ code: "invalid_client", response: { data: { error: "invalid_grant" } } }, "unknown"],
  ])("classifies structured SDK envelope %j as %s without leaking", (shape, code) => {
    const error = { ...shape, message: privatePayload, config: { data: privatePayload, client_id: secrets[2] } }
    const before = JSON.stringify(error)
    const result = diagnostic(error)
    expect(result).toEqual({ code, actionHint: expect.any(String), retryAfterSeconds: null })
    for (const secret of secrets) expect(JSON.stringify(result)).not.toContain(secret)
    expect(JSON.stringify(error)).toBe(before)
  })

  it("does not infer OAuth or permission errors from descriptions or request/query payloads", () => {
    const result = diagnostic({ message: "invalid_client invalid_grant PERMISSION_DENIED", config: { data: { error: "invalid_client" } }, request: { code: 403 }, query: { code: 7 }, response: { data: { error_description: "invalid_grant", errors: [{ message: "USER_PERMISSION_DENIED" }] } } })
    expect(result.code).toBe("unknown")
    for (const error of [null, undefined, "invalid_client"]) expect(diagnostic(error).code).toBe("unknown")
  })

  it("preserves Meta 613 structured timing and unknown timing", () => {
    expect(diagnostic({ error: { code: 613 }, headers: new Headers({ "retry-after": "7" }) })).toMatchObject({ code: "rate_limit", providerCode: 613, retryAfterSeconds: 7 })
    expect(diagnostic(new Error(`(#613) ${privatePayload}`))).toMatchObject({ code: "rate_limit", providerCode: 613, retryAfterSeconds: null })
    expect(diagnostic({ status: 429, retryAfterSeconds: 12 }).retryAfterSeconds).toBe(12)
  })

  it.each(["invalid_client", "invalid_grant", "permission_denied", "unknown"])("Google entity read fails once without retry or mutation: %s", async code => {
    const error = { response: { status: code === "permission_denied" ? 403 : 400, data: { error: code, error_description: privatePayload } }, config: { data: privatePayload } }
    m.query.mockRejectedValueOnce(error)
    const context = { user: { role: "admin_mbc", companies: ["ALL"] } } as McpContext
    try {
      await entityState(context, { platform: "google", company: "MBC", entity: "campaign", id: "1234567890" })
      expect.unreachable("Provider rejection must fail the read")
    } catch (caught) {
      const message = (caught as Error).message
      expect(JSON.parse(message).code).toBe(code)
      for (const secret of secrets) expect(message).not.toContain(secret)
    }
    expect(m.query).toHaveBeenCalledTimes(1)
    expect(m.mutate).not.toHaveBeenCalled()
    expect(m.state).not.toHaveBeenCalled()
  })
})

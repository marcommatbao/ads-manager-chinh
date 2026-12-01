// Bounded, read-only MCP observations. No mutation/proposal dependencies.
import { z } from "zod"
import { classifyMetaAuthError } from "@/lib/meta/auth-error"
import type { McpContext } from "./auth"
import { readSettings, writesToday } from "./store"
import { hasPermission } from "@/lib/permissions"
import { readGoogleCampaignState, readMetaNodeState } from "@/lib/campaigns/mutations"
import { getGoogleAdsCustomer, GOOGLE_CUSTOMER_IDS } from "@/lib/google-ads-client"
import { META_GRAPH_BASE } from "@/lib/meta/graph-version"
import { allowedCompanies, requireCo, ToolError } from "./tools/kit"

export const entityStateSchema = {
  platform: z.enum(["meta", "google"]),
  company: z.string().min(1).max(80),
  entity: z.enum(["campaign", "adset", "ad", "adgroup"]),
  id: z.string().regex(/^\d{5,25}$/),
  parent_id: z.string().regex(/^\d{5,25}$/).optional().describe("Expected direct parent; mismatch is refused"),
}
export type EntityStateArgs = { platform: "meta" | "google"; company: string; entity: "campaign" | "adset" | "ad" | "adgroup"; id: string; parent_id?: string }

export function writeReadiness(ctx: McpContext) {
  const checkedAt = new Date()
  const s = readSettings(), used = writesToday(ctx.key.id, checkedAt)
  const permissions = { can_edit: hasPermission(ctx.user.role, "can_edit"), can_manage_budget: hasPermission(ctx.user.role, "can_manage_budget") }
  const companies = allowedCompanies(ctx)
  return {
    checkedAt: checkedAt.toISOString(), writesEnabled: s.writesEnabled, keyMode: ctx.key.mode, role: ctx.user.role,
    allowedCompanies: companies, permissions,
    dailyLimit: s.maxWritesPerDay, writesToday: used, remaining: Math.max(0, s.maxWritesPerDay - used), dailyTimezone: "Asia/Ho_Chi_Minh",
    eligibleNow: s.writesEnabled && ctx.key.mode === "write" && permissions.can_edit && companies.length > 0 && used < s.maxWritesPerDay,
    limitation: "Observation only; does not validate provider credentials, target membership, runtime qualification or guarantee a future apply. Apply rechecks its own gates.",
  }
}

/** Only structured provider timing is accepted; unknown timing stays null. Never retry. */
export function providerReadError(error: unknown): ToolError {
  const auth = classifyMetaAuthError(error)
  if (auth) return new ToolError(JSON.stringify(auth))
  const e = error as { code?: unknown; status?: unknown; message?: unknown; retryAfterSeconds?: unknown; error?: { code?: unknown }; headers?: { get?: (key: string) => string | null } }
  const responseError = (error as { response?: { data?: { error?: { code?: unknown } } } } | null)?.response?.data?.error
  const code = responseError?.code ?? e?.error?.code ?? e?.code
  const limited = code === 613 || code === "613" || e?.status === 429 || /(?:#613\b|\(#613\))/.test(String(e?.message ?? ""))
  if (limited) {
    const raw = e?.retryAfterSeconds ?? e?.headers?.get?.("retry-after")
    let seconds: number | null = null
    if (raw != null && /^\d+(?:\.\d+)?$/.test(String(raw))) seconds = Number(raw)
    else if (typeof raw === "string" && Number.isFinite(Date.parse(raw))) seconds = Math.max(0, Math.ceil((Date.parse(raw) - Date.now()) / 1000))
    if (seconds !== null && !Number.isFinite(seconds)) seconds = null
    return new ToolError(JSON.stringify({ code: "rate_limit", providerCode: code === 613 || code === "613" || /#613\b/.test(String(e?.message ?? "")) ? 613 : null, retryAfterSeconds: seconds, message: "Provider rate limit; no write retried. Retry timing is unknown unless supplied by provider." }))
  }
  // Inspect only documented error envelopes, never request/config/query payloads or
  // free-form descriptions. OAuth codes identify a category, not a faulty secret.
  const record = (v: unknown): Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {}
  const root = record(error), response = record(root.response), data = record(response.data)
  const envelope = record(data.error), directError = record(root.error)
  const codes = [root.code, root.status, root.error, directError.code, directError.status, response.status, data.error, envelope.code, envelope.status]
  const errors = [root.errors, data.errors, envelope.errors]
  for (const list of errors) {
    if (!Array.isArray(list)) continue
    for (const item of list.slice(0, 50)) {
      const entry = record(item), errorCode = record(entry.error_code ?? entry.errorCode)
      codes.push(entry.reason, entry.code, entry.status, errorCode.authorization_error, errorCode.authorizationError)
    }
  }
  const invalidClient = codes.includes("invalid_client"), invalidGrant = codes.includes("invalid_grant")
  // Conflicting OAuth categories are deliberately unknown.
  const diagnosticCode = invalidClient && invalidGrant ? "unknown" : invalidClient ? "invalid_client" : invalidGrant ? "invalid_grant"
    : codes.some(v => v === 403 || v === "403" || v === 7 || v === "7" || v === "PERMISSION_DENIED" || v === "USER_PERMISSION_DENIED") ? "permission_denied" : "unknown"
  const actionHints = {
    invalid_client: "Check server-side OAuth client configuration and authorization setup; this category does not identify an exact credential fault.",
    invalid_grant: "Review the OAuth grant and reauthorize if needed; this category does not establish why the grant was rejected.",
    permission_denied: "Review account access, granted scopes and Google Ads authorization; permission denial does not establish a credential fault.",
    unknown: "Provider state could not be verified; inspect sanitized server-side diagnostics before changing credentials.",
  }
  return new ToolError(JSON.stringify({ code: diagnosticCode, actionHint: actionHints[diagnosticCode], retryAfterSeconds: null }))
}

const idValue = (v: unknown): string | null => typeof v === "string" && /^\d{5,25}$/.test(v) ? v : typeof v === "number" && Number.isSafeInteger(v) ? String(v) : null
const text = (v: unknown): string | null => typeof v === "string" && /^[A-Za-z0-9_ -]{1,64}$/.test(v) ? v : null

export async function entityState(ctx: McpContext, args: EntityStateArgs) {
  const a = z.object(entityStateSchema).strict().parse(args)
  const company = requireCo(ctx, a.company) // Before any resolver/provider call.
  if (a.platform === "google") {
    if (a.entity !== "campaign" && a.entity !== "adgroup") throw new ToolError("Unsupported Google entity")
    if (a.entity === "campaign") {
      const st = await readGoogleCampaignState(company, a.id).catch(e => { throw providerReadError(e) })
      if (!st.accountId || st.accountId !== GOOGLE_CUSTOMER_IDS[company]?.replace(/-/g, "") || st.resourceName !== `customers/${st.accountId}/campaigns/${a.id}` || a.parent_id) throw new ToolError("Entity account binding could not be verified")
      return { platform: a.platform, entity: a.entity, id: a.id, company, campaign_id: a.id, parent_id: null, account_id: st.accountId, currency: st.currency,
        status: st.status, dailyBudget: st.dailyBudget, budgetResourceName: st.budgetResourceName, budgetOwnership: st.budgetOwnership,
        budgetReady: st.budgetOwnership?.safe === true, checkedAt: new Date().toISOString(), source: "google_ads_exact_query",
        bindingLimitation: "Read-time observation only; ownership is rechecked before budget mutation." }
    }
    const group = a.entity === "adgroup"
    const fields = group ? "ad_group.id, ad_group.status, campaign.id" : "campaign.id, campaign.status"
    let rows
    try { rows = await getGoogleAdsCustomer(company).query(`SELECT customer.id, customer.currency_code, ${fields} FROM ${group ? "ad_group" : "campaign"} WHERE ${group ? "ad_group" : "campaign"}.id = ${a.id} LIMIT 1`) }
    catch (e) { throw providerReadError(e) }
    const r = rows[0], node = group ? r?.ad_group : r?.campaign
    const account = idValue(r?.customer?.id), parent = group ? idValue(r?.campaign?.id) : null
    if (!node || idValue(node.id) !== a.id || !account || account !== GOOGLE_CUSTOMER_IDS[company]?.replace(/-/g, "") || (group && !parent) || (a.parent_id && a.parent_id !== parent)) throw new ToolError("Entity account or parent binding could not be verified")
    return { platform: a.platform, entity: a.entity, id: a.id, company, account_id: account, parent_id: parent, campaign_id: group ? parent : a.id, status: typeof node.status === "number" ? node.status : text(node.status), currency: text(r.customer?.currency_code), checkedAt: new Date().toISOString(), source: "google_ads_exact_query", bindingLimitation: "Explicit provider customer and parent fields checked against configured company customer; read-time observation only." }
  }
  if (a.entity === "adgroup") throw new ToolError("Unsupported Meta entity")
  let authorized
  try { authorized = await readMetaNodeState(ctx.user, a.id) }
  catch (e) { throw providerReadError(e) }
  if (authorized.company !== company) throw new ToolError("Entity not accessible in this company")
  const fields = a.entity === "campaign" ? "id,account_id,status,effective_status,objective" : a.entity === "adset" ? "id,account_id,campaign_id,status,effective_status,optimization_goal" : "id,account_id,campaign_id,adset_id,status,effective_status"
  let data: Record<string, unknown>
  try {
    const token = process.env.META_ACCESS_TOKEN
    if (!token) throw new Error("Unavailable")
    const url = new URL(`${META_GRAPH_BASE}/${a.id}`)
    url.searchParams.set("fields", fields)
    const res = await fetch(url, { method: "GET", headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(15_000) })
    data = await res.json()
    if (!res.ok || data.error) throw { status: res.status, error: data.error, headers: res.headers }
  } catch (e) { throw providerReadError(e) }
  const account = idValue(data.account_id), campaign = a.entity === "campaign" ? a.id : idValue(data.campaign_id)
  const parent = a.entity === "ad" ? idValue(data.adset_id) : a.entity === "adset" ? campaign : null
  const kindOK = a.entity === "campaign" ? authorized.kind === "campaign" && !!data.objective : authorized.kind === "child" && (a.entity === "adset" ? !!data.optimization_goal : !!parent)
  if (idValue(data.id) !== a.id || !account || !campaign || !kindOK || (a.entity !== "campaign" && campaign !== authorized.campaignId) || (a.parent_id && a.parent_id !== parent)) throw new ToolError("Entity account or parent binding could not be verified")
  return { platform: a.platform, entity: a.entity, id: a.id, company, account_id: account, parent_id: parent, campaign_id: campaign, adset_id: a.entity === "ad" ? parent : a.entity === "adset" ? a.id : null, status: text(data.status), effective_status: text(data.effective_status), currency: null, checkedAt: new Date().toISOString(), source: "meta_exact_node_after_authorized_resolver", bindingLimitation: "Company authorization uses existing provider campaign-name resolver. Explicit account_id is independently observed, not proof of company-to-account ownership. Currency not requested from an account endpoint. Read-time observation only." }
}

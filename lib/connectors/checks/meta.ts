// Meta (Facebook) Ads connector check. Never return provider payloads or messages.
import type { CheckResult } from "../types";
import { META_GRAPH_BASE } from "@/lib/meta/graph-version";
import { classifyMetaAuthError } from "@/lib/meta/auth-error";

export async function checkMeta(): Promise<CheckResult> {
  const token = process.env.META_ACCESS_TOKEN;
  const accountId = process.env.META_AD_ACCOUNT_ID;
  if (!token || !accountId) {
    return { ok: false, status: "missing_config", failureCategory: "invalid_config", failureReason: "META_ACCESS_TOKEN or META_AD_ACCOUNT_ID not set" };
  }
  try {
    const fmtId = accountId.startsWith("act_") ? accountId : `act_${accountId}`;
    const res = await fetch(`${META_GRAPH_BASE}/${fmtId}?fields=id,name`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json() as { id?: string; error?: { code?: number | string; error_subcode?: number | string } };
    if (!res.ok || data.error) {
      const auth = classifyMetaAuthError(data);
      if (auth) return { ok: false, status: "auth_error", failureCategory: "auth", failureReason: auth.code, note: `${auth.action}: ${auth.actionHint}` };
      if (res.status === 429 || data.error?.code === 613 || data.error?.code === "613") {
        return { ok: false, status: "service_error", failureCategory: "rate_limit", failureReason: "Meta rate limit; no retry attempted" };
      }
      return { ok: false, status: "service_error", failureCategory: "server_error", failureReason: "Meta account check failed" };
    }
    if (data.id !== fmtId) return { ok: false, status: "service_error", failureCategory: "unknown", failureReason: "Meta account binding could not be verified" };
    return { ok: true, status: "healthy", note: "Meta account access verified" };
  } catch (e) {
    const auth = classifyMetaAuthError(e);
    if (auth) return { ok: false, status: "auth_error", failureCategory: "auth", failureReason: auth.code, note: `${auth.action}: ${auth.actionHint}` };
    const network = e instanceof Error && ["TimeoutError", "AbortError"].includes(e.name);
    return { ok: false, status: "service_error", failureCategory: network ? "network" : "unknown", failureReason: network ? "Meta account check timed out or was aborted" : "Meta account check could not be completed" };
  }
}

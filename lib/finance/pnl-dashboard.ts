import type { MbcPnl, MbiPnl } from "./company-pnl";

/** Stable, allowlisted diagnostics only: provider messages may contain URLs/tokens. */
export function spendErrorReason(error: string | null): string | null {
  if (!error) return null;
  if (/invalid_grant/i.test(error)) return "reauthorization_required (invalid_grant)";
  if (/timeout|timed out|aborted/i.test(error)) return "timeout";
  if (/fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|network/i.test(error)) return "transport_error";
  if (/rate.?limit|request limit|too many|quota/i.test(error)) return "rate_limited";
  if (/not configured|chưa cấu hình|NOT_CONFIGURED/i.test(error)) return "not_configured";
  return "provider_error";
}

/** Dashboard boundary: keep legacy numeric service consumers unchanged. */
export function dashboardPnl<T extends MbcPnl | MbiPnl>(data: T) {
  const facebookError = spendErrorReason(data.spendFacebookError);
  const googleError = spendErrorReason(data.spendGoogleError);
  const missing = Boolean(facebookError || googleError);
  return {
    ...data,
    spendStatus: missing
      ? facebookError && googleError && data.spendManual === 0 ? "unavailable" as const : "partial" as const
      : "complete" as const,
    spendFacebookError: facebookError,
    spendGoogleError: googleError,
    spendFacebook: facebookError ? null : data.spendFacebook,
    spendGoogle: googleError ? null : data.spendGoogle,
    spendByChannel: {
      ...data.spendByChannel,
      facebook: facebookError ? null : data.spendByChannel.facebook,
      google: googleError ? null : data.spendByChannel.google,
    },
    totalSpend: missing ? null : data.totalSpend,
    netSpend: missing ? null : data.netSpend,
    costPerOrder: missing || ("revenueSourceError" in data ? data.revenueSourceError : data.ordersSourceError)
      ? null : data.costPerOrder,
    ...("adCostRatioPct" in data ? {
      adCostRatioPct: missing || data.revenueSourceError ? null : data.adCostRatioPct,
    } : {}),
  };
}

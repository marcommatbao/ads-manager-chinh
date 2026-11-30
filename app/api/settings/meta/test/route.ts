import { NextRequest, NextResponse } from "next/server";
import { isMaskedPlaceholder } from "@/lib/settings/validators/credentials";
import { getCurrentUser } from "@/lib/auth";
import { guardViewCredentials } from "@/lib/settings/guards";
import { META_GRAPH_BASE } from "@/lib/meta/graph-version";

type ObjectData = Record<string, unknown>;
class MetaFailure { constructor(readonly detail: ObjectData) {} }
const object = (v: unknown): ObjectData => v !== null && typeof v === "object" && !Array.isArray(v) ? v as ObjectData : {};
const usable = (v: unknown) => typeof v === "string" && v.trim() && !isMaskedPlaceholder(v) && !v.includes("••••") ? v.trim() : undefined;
const failure = (kind: string, error: string) => ({ kind, error });

// Only POST's body can supply credentials. GET ignores all URL parameters.
export async function POST(request: NextRequest) { return run(request, true); }
export async function GET(request: NextRequest) { return run(request, false); }

async function run(request: NextRequest, readBody: boolean) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.mustChangePassword) return NextResponse.json({ error: "Password change required" }, { status: 403 });
  const denied = guardViewCredentials(user);
  if (denied) return denied;

  const body = readBody ? object(await request.json().catch(() => null)) : {};
  const token = usable(body.token) || usable(process.env.META_ACCESS_TOKEN);
  const suppliedAccount = body.adAccountId;
  if (suppliedAccount !== undefined && typeof suppliedAccount !== "string") {
    return NextResponse.json({ ok: false, configured: !!token, authenticated: false, ...failure("invalid_account", "Invalid ad account ID") });
  }
  const rawAccount = (typeof suppliedAccount === "string" ? suppliedAccount.trim() : "") || process.env.META_AD_ACCOUNT_ID?.trim();
  const state = { configured: !!token, authenticated: false, accountVerified: false };
  const fail = (detail: ObjectData) => NextResponse.json({ ok: false, ...state, ...detail });
  if (!token) return fail(failure("not_configured", "No access token configured"));
  if (!rawAccount) return fail(failure("account_not_configured", "No ad account configured"));
  if (!/^(?:act_)?[0-9]{1,32}$/.test(rawAccount)) return fail(failure("invalid_account", "Invalid ad account ID"));
  const accountId = `act_${rawAccount.replace(/^act_/, "")}`;

  // One deadline covers both reads and response parsing; no retries or redirects.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  async function graph(path: string): Promise<ObjectData> {
    const response = await fetch(`${META_GRAPH_BASE}/${path}`, {
      method: "GET", headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal, cache: "no-store", redirect: "error",
    });
    let data: ObjectData;
    try { data = object(await response.json()); }
    catch { throw new MetaFailure(failure("invalid_response", "Invalid response from Meta")); }
    const error = object(data.error);
    const code = error.code;
    const subcode = error.error_subcode;
    if (response.status === 429 || [4, 17, 32, 613, 80004].includes(code as number)) {
      throw new MetaFailure(failure("rate_limited", "Meta rate limit reached; try later"));
    }
    if (code === 190 || code === 460 || response.status === 401) {
      throw new MetaFailure({ ...failure("authentication", "Meta token authentication failed; reconnect Meta"),
        ...(code === 190 || code === 460 ? { code } : {}),
        ...(subcode === 460 ? { subcode: 460 } : {}) });
    }
    if (!response.ok || data.error) throw new MetaFailure(failure("provider_error", "Meta could not verify this connection"));
    return data;
  }
  try {
    const me = await graph("me?fields=id");
    if (typeof me.id !== "string" || !/^[0-9]{1,32}$/.test(me.id)) return fail(failure("invalid_response", "Invalid identity response from Meta"));
    state.authenticated = true;
    const account = await graph(`${accountId}?fields=id,account_id,account_status,currency`);
    if (account.id !== accountId || account.account_id !== accountId.slice(4)) {
      return fail(failure("account_mismatch", "Meta did not confirm the requested ad account"));
    }
    if (!Number.isInteger(account.account_status) || typeof account.currency !== "string" || !/^[A-Z]{3}$/.test(account.currency)) {
      return fail(failure("invalid_response", "Meta did not return account status and currency"));
    }
    state.accountVerified = true;
    return NextResponse.json({ ok: true, ...state, userId: me.id, userName: "", accountName: "",
      accountId: account.id, accountStatus: account.account_status, currency: account.currency });
  } catch (error) {
    if (error instanceof MetaFailure) return fail(error.detail);
    return fail(failure(controller.signal.aborted ? "timeout" : "network", controller.signal.aborted ? "Meta connection check timed out" : "Unable to reach Meta"));
  } finally { clearTimeout(timer); }
}

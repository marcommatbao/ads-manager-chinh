import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { guardSuperAdmin } from "@/lib/settings/guards";
import { provisionTeamsClaims, teamsClaimsFile, teamsClaimStatus, teamsReconcileSchema, TeamsNotificationClaims } from "@/lib/teams-notification-claim";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
async function authorize() {
  const user = await getCurrentUser();
  if (!user) return { denied: json({ error: "UNAUTHORIZED" }, 401) };
  if (user.mustChangePassword) return { denied: json({ error: "PASSWORD_CHANGE_REQUIRED" }, 403) };
  const denied = guardSuperAdmin(user);
  return denied ? { denied } : { user };
}
export async function GET(request?: Request) {
  const auth = await authorize(); if (auth.denied) return auth.denied;
  const raw = request ? new URL(request.url).searchParams.get("offset") ?? "0" : "0";
  if (!/^(0|[1-9][0-9]{0,6})$/.test(raw) || Number(raw) > 1000000) return json({ error: "INVALID" }, 400);
  return json({ ...teamsClaimStatus(teamsClaimsFile(), Number(raw)), resendAllowed: false });
}
export async function POST(request: Request) {
  const auth = await authorize(); if (auth.denied) return auth.denied;
  let sameOrigin = false;
  try {
    const origin = new URL(request.headers.get("origin") ?? "");
    // Next standalone may normalize request.url to its bind hostname. Compare
    // the browser Origin to the actual Host instead, not untrusted forwarded headers.
    sameOrigin = ["http:", "https:"].includes(origin.protocol) &&
      !origin.username && !origin.password && origin.origin === request.headers.get("origin") &&
      origin.host === (request.headers.get("host") ?? new URL(request.url).host);
  } catch { /* malformed or missing Origin is denied */ }
  if (!sameOrigin ||
    ![null, "same-origin"].includes(request.headers.get("sec-fetch-site")) ||
    request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return json({ error: "CSRF_DENIED" }, 403);
  let store: TeamsNotificationClaims | undefined;
  try {
    const reader = request.body?.getReader(); if (!reader) return json({ error: "INVALID" }, 400);
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 2048) { await reader.cancel(); return json({ error: "INVALID" }, 400); } chunks.push(value); }
    } finally { reader.releaseLock(); }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body?.operation === "provision" && Object.keys(body).length === 2 && body.confirmation === "FIRST_USE_PERSISTENT_VOLUME") {
      if (teamsClaimStatus().readiness !== "not_provisioned") return json({ error: "PROVISIONING_BLOCKED" }, 409);
      provisionTeamsClaims(teamsClaimsFile(), auth.user!.id);
      return json({ outcome: "provisioned_no_messages_sent", ...teamsClaimStatus() });
    }
    const parsed = teamsReconcileSchema.safeParse(body);
    if (!parsed.success) return json({ error: "RECONCILIATION_INVALID" }, 400);
    store = new TeamsNotificationClaims(teamsClaimsFile());
    return json(store.reconcile(parsed.data, auth.user!.id));
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (error instanceof SyntaxError) return json({ error: "INVALID" }, 400);
    return json({ error: code === "RECONCILIATION_CONFLICT" ? code : "TEAMS_CLAIM_STORE_UNAVAILABLE" }, code === "RECONCILIATION_CONFLICT" ? 409 : 503);
  } finally { store?.close(); }
}

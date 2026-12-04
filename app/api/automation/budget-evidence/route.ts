import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { cookies } from "next/headers";
import { z } from "zod";
import { decodeSessionToken, resolveSession, type SessionMemberRecord, type SessionUser } from "@/lib/auth";
import { isCompany } from "@/lib/companies/registry";
import { collectHumanBudget } from "@/lib/automation/google-budget-evidence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const input = z.strictObject({ company: z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/), accountId: z.string().regex(/^[1-9][0-9]{0,19}$/), campaignId: z.string().regex(/^[1-9][0-9]{0,19}$/) });
class Rejection extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
const deny = (status: number, code: string): never => { throw new Rejection(status, code); };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
function authorize(user: SessionUser | null, subject?: string, company?: string): SessionUser {
  if (!user) return deny(401, "UNAUTHORIZED");
  if (user.role !== "super_admin" || user.mustChangePassword || user.id.startsWith("seo_") || (subject && user.id !== subject)) return deny(403, "FORBIDDEN");
  if (company && (!isCompany(company) || !(user.companies.includes(company) || user.companies.includes("ALL")))) return deny(403, "COMPANY_SCOPE_DENIED");
  return user;
}
async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return deny(400, "INVALID_INPUT");
  const deadline = performance.now() + 5000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let complete = false;
  try {
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Rejection(504, "BODY_READ_TIMEOUT")), 5000); });
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await Promise.race([reader.read(), timeout]);
      if (performance.now() >= deadline) return deny(504, "BODY_READ_TIMEOUT");
      if (done) break;
      size += value.byteLength;
      if (size > 8192) return deny(413, "BODY_TOO_LARGE");
      chunks.push(value);
    }
    complete = true;
    try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))); }
    catch { return deny(400, "INVALID_INPUT"); }
  } finally {
    clearTimeout(timer);
    // Never await an untrusted stream's cancellation promise. Pending reads settle
    // on cancellation; late completion cannot resume collection after rejection.
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  try {
    const token = (await cookies()).get("adscommand_session")?.value;
    if (!token) return deny(401, "UNAUTHORIZED");
    const subject = authorize(decodeSessionToken(token)).id;
    const freshUser = () => {
      const members: SessionMemberRecord[] = JSON.parse(readFileSync(resolve("data/team-members.json"), "utf8"));
      return resolveSession(token, id => members.find(m => m.id === id) ?? null);
    };
    authorize(freshUser(), subject);
    const origin = request.headers.get("origin"), host = request.headers.get("host");
    let sameOrigin = false;
    try {
      const url = new URL(origin!);
      sameOrigin = url.origin === origin && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password && !!host && url.host === host;
    } catch { /* fail closed */ }
    if (!sameOrigin || ![null, "same-origin"].includes(request.headers.get("sec-fetch-site")) || request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return deny(403, "CSRF_DENIED");
    if (new URL(request.url).search) return deny(400, "INVALID_INPUT");
    const parsed = input.safeParse(await readBody(request));
    if (!parsed.success) return deny(400, "INVALID_INPUT");
    const target = parsed.data;
    const reauthenticate = async () => {
      if ((await cookies()).get("adscommand_session")?.value !== token) return deny(403, "FORBIDDEN");
      // Resolve the ORIGINAL signed cookie against fresh storage, including its
      // session_version. No team-store initialization or coordinator dependency.
      authorize(freshUser(), subject, target.company);
    };
    await reauthenticate();
    const evidence = await collectHumanBudget(target);
    await reauthenticate();
    const b = evidence.budget, now = Date.now();
    if (b.company !== target.company || b.accountId !== target.accountId || b.campaignId !== target.campaignId || b.provider !== "google" || b.moneyScale !== 1000000 || !Number.isSafeInteger(b.budgetMinor) || b.budgetMinor <= 0 || b.explicitlyShared !== false || b.linkedCampaignIds.length !== 1 || b.linkedCampaignIds[0] !== target.campaignId || typeof b.budgetResource !== "string" || !new RegExp(`^customers/${target.accountId}/campaignBudgets/[1-9][0-9]{0,19}$`).test(b.budgetResource) || (typeof b.currency !== "string" || !Intl.supportedValuesOf("currency").includes(b.currency)) || !/^google-budget-micros-v1:[a-f0-9]{64}$/.test(evidence.provenance) || !Number.isFinite(Date.parse(evidence.observedAt)) || Date.parse(evidence.observedAt) > now || now - Date.parse(evidence.observedAt) > 30000 || !Number.isFinite(Date.parse(evidence.expiresAt)) || Date.parse(evidence.expiresAt) <= now || Date.parse(evidence.expiresAt) !== Date.parse(evidence.observedAt) + 30000) return deny(503, "SOURCE_UNVERIFIED");
    return json({ budget: { ...target, provider: "google", budgetResource: b.budgetResource, currency: b.currency, moneyScale: 1000000, budgetMinor: b.budgetMinor, explicitlyShared: false, linkedCampaignIds: [target.campaignId] }, provenance: evidence.provenance, observedAt: new Date(evidence.observedAt).toISOString(), expiresAt: new Date(evidence.expiresAt).toISOString(), executionAllowed: false, approvalGranted: false });
  } catch (error) {
    if (error instanceof Rejection) return json({ error: error.code }, error.status);
    if (error instanceof Error && error.message === "SOURCE_READ_TIMEOUT") return json({ error: "SOURCE_READ_TIMEOUT" }, 504);
    return json({ error: "EVIDENCE_UNAVAILABLE" }, 503);
  }
}

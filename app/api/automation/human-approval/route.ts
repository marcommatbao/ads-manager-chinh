import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getCurrentUser, resolveSession, decodeSessionToken, type SessionMemberRecord } from "@/lib/auth";
import { authorizeHuman, collectHumanBudget, createHumanApprovalService, HumanApprovalError, openHumanCoordinator } from "@/lib/automation/human-approval";
import { z } from "zod";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown,status=200) => Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new HumanApprovalError(400, "INVALID_INPUT");
  const deadline = performance.now() + 5000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let complete = false;
  try {
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new HumanApprovalError(504, "BODY_READ_TIMEOUT")), 5000); });
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await Promise.race([reader.read(), timeout]);
      if (performance.now() >= deadline) throw new HumanApprovalError(504, "BODY_READ_TIMEOUT");
      if (done) break;
      size += value.byteLength;
      if (size > 8192) throw new HumanApprovalError(413, "BODY_TOO_LARGE");
      chunks.push(value);
    }
    complete = true;
    try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))); }
    catch { throw new HumanApprovalError(400, "INVALID_INPUT"); }
  } finally {
    clearTimeout(timer);
    // Never await an untrusted stream's cancellation promise. Pending reads settle
    // on cancellation; late completion cannot resume collection after rejection.
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  let coordinator: ReturnType<typeof openHumanCoordinator> | undefined;
  try {
    authorizeHuman(await getCurrentUser());
    const token = (await cookies()).get("adscommand_session")?.value;
    if (!token || decodeSessionToken(token)?.mustChangePassword) throw new HumanApprovalError(403,"FORBIDDEN");
    const origin = request.headers.get("origin"), host = request.headers.get("host");
    let valid = false;
    try { const u = new URL(origin!); valid = u.origin===origin && ["https:","http:"].includes(u.protocol) && !u.username && !u.password && !!host && u.host===host; } catch { /* deny */ }
    if (!valid || ![null,"same-origin"].includes(request.headers.get("sec-fetch-site")) || request.headers.get("content-type")?.split(";")[0].trim()!=="application/json") throw new HumanApprovalError(403,"CSRF_DENIED");
    const raw = await readBody(request);
    coordinator = openHumanCoordinator();
    const service = createHumanApprovalService({ coordinator,currentUser:getCurrentUser,collect:collectHumanBudget,sessionProofHash:createHash("sha256").update(token).digest("hex"),lockedUser:() => {
      const members: SessionMemberRecord[] = JSON.parse(readFileSync(resolve("data/team-members.json"),"utf8"));
      return resolveSession(token,id=>members.find(m=>m.id===id)??null);
    } });
    return json(await service.handle(raw));
  } catch (e) {
    if (e instanceof HumanApprovalError) return json({error:e.message},e.status);
    if (e instanceof z.ZodError || e instanceof SyntaxError) return json({error:"INVALID_INPUT"},400);
    const code=e instanceof Error ? e.message : "";
    return json({error:code.startsWith("EXECUTION_COORDINATOR_") ? code : "APPROVAL_REJECTED"},code.startsWith("EXECUTION_COORDINATOR_")?503:409);
  } finally { coordinator?.close(); }
}

/* Admin integration contract (no UI in this change):
 * POST application/json, authenticated cookie + exact Origin/Host required.
 * prepare: company/accountId/campaignId, explicit proposedBudgetMinor,
 *          currency and moneyScale:1000000, matched to fresh provider evidence,
 *          expiresAt (<=1 hour), all five limits. No recommended/default money.
 * All *Minor money (proposal AND delta limits) is INTEGER GOOGLE MICROS,
 * never currency major units or ISO cents. E.g. 1 USD = 1000000 units.
 * Account currency comes from Google; mismatches/omitted scale are rejected.
 * Evidence expires 30 seconds after the budget SELECT read; this is read-time freshness,
 * not analytical sample freshness/quality. Recollect before approval; any source
 * change requires prepare/review again. No provider submission route exists.
 * Returns id/hash/request; show full sourceScope/sourceHash/sourceReadAt,
 * currency/moneyScale/resource, before/proposed, limits, epoch and validity.
 * approve/revoke/readiness: {operation,company,id,expectedHash}; stale content
 * must be prepared/reviewed again, never silently corrected by server.
 * kill: {operation:'kill',company,expectedEpoch}; increments company epoch,
 * never resets claims/reservations/fences. Re-enable has NO human HTTP route.
 * prepare is not approval. Only explicit approve registers coordinator authority.
 * Approved responses remain integration_blocked/executionAllowed:false.
 * Integration qualification is code-owned; no client boolean or env override.
 * Main owns offline initializeCoordinatorOffline/migrateCoordinatorHumanOffline,
 * backup inspection/publication, common writer scope and shared runtime proof.
 */

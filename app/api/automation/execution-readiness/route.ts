import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { cookies } from "next/headers";
import { z } from "zod";
import { decodeSessionToken, resolveSession, type SessionMemberRecord, type SessionUser } from "@/lib/auth";
import { openIntegratedBudgetComposition } from "@/lib/automation/integrated-budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const input = z.strictObject({});
class Rejection extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
const deny = (status: number, code: string): never => { throw new Rejection(status, code); };
const json = (body: Record<string, unknown>, status = 200) => Response.json({ ...body, executionAllowed: false }, { status, headers: { "Cache-Control": "no-store" } });
function authorize(user: SessionUser | null, subject?: string): SessionUser {
  if (!user) return deny(401, "UNAUTHORIZED");
  if (user.role !== "super_admin" || user.mustChangePassword || user.id.startsWith("seo_") || (subject && user.id !== subject)) return deny(403, "FORBIDDEN");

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
    const reauthenticate = async () => {
      if ((await cookies()).get("adscommand_session")?.value !== token) return deny(403, "FORBIDDEN");
      // Resolve the ORIGINAL signed cookie against fresh storage, including its
      // session_version. No team-store initialization or coordinator dependency.
      authorize(freshUser(), subject);
    };
    await reauthenticate();
    const composition = await openIntegratedBudgetComposition();
    const result = composition.readiness();
    await reauthenticate();
    // Project a fixed diagnostic vocabulary; never forward error messages or
    // future coordinator/provider fields into this Admin response.
    const local = "local" in result ? result.local : undefined;
    if (!local) return deny(503, "READINESS_UNAVAILABLE");
    return json({ status: "integration_blocked", executionAllowed: false,
      local: {
        database: ["missing", "available"].includes(local.database) ? local.database : "unavailable",
        marker: ["missing", "available"].includes(local.marker) ? local.marker : "unavailable",
        schema: ["compatible", "incompatible"].includes(local.schema) ? local.schema : "not_checked",
        enrollment: local.enrollment === "domain_verified" ? "domain_verified" : "unverified",
      },
      blockers: ["canonical_mount_shared_across_all_writers_unqualified", "runtime_rest_proxy_single_attempt_unqualified", "outside_writer_exclusion_unqualified", "exact_business_canary_scope_not_supplied"],
    });
  } catch (error) {
    if (error instanceof Rejection) return json({ error: error.code }, error.status);
    return json({ error: "READINESS_UNAVAILABLE" }, 503);
  }
}

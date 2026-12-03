import { getCurrentUser } from "@/lib/auth";
import { boundedAdminFailure } from "@/lib/automation/bounded-policy-admin";
import { scheduledShadowRuntime } from "@/lib/automation/scheduled-shadow-runtime";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(request: Request) {
  try {
    // Cookie human session only; no bearer/cron fallback.
    const user = await getCurrentUser();
    if (!user) return json({ error: "UNAUTHORIZED" }, 401);
    if (user.role !== "super_admin" || user.id.startsWith("seo_") || user.mustChangePassword) return json({ error: "FORBIDDEN" }, 403);
    let sameOrigin = false;
    try {
      const raw = request.headers.get("origin") ?? "", origin = new URL(raw);
      sameOrigin = ["http:", "https:"].includes(origin.protocol) && !origin.username && !origin.password && origin.origin === raw && origin.host === (request.headers.get("host") ?? new URL(request.url).host);
    } catch { /* deny */ }
    if (!sameOrigin || ![null, "same-origin"].includes(request.headers.get("sec-fetch-site")) || request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return json({ error: "CSRF_DENIED" }, 403);
    const reader = request.body?.getReader();
    if (!reader) return json({ error: "INVALID_INPUT" }, 400);
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength;
        if (size > 16384) { await reader.cancel(); return json({ error: "BODY_TOO_LARGE" }, 413); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    return json(await scheduledShadowRuntime().admin(JSON.parse(Buffer.concat(chunks).toString("utf8"))));
  } catch (error) { const code = error instanceof Error ? error.message : "";
    if (code === "UNAUTHORIZED" || code === "FORBIDDEN") return json({ error: code }, code === "UNAUTHORIZED" ? 401 : 403);
    if (["SHADOW_CONFIG_CONFLICT", "SHADOW_POLICY_DENIED", "SHADOW_CAPACITY_REACHED", "SHADOW_ALREADY_INITIALIZED"].includes(code)) return json({ error: code }, 409);
    const failure = boundedAdminFailure(error); return json({ error: failure.error }, failure.status); }
}

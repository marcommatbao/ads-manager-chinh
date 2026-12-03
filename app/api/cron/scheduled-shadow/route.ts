import { NextRequest } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { withJobTracing } from "@/lib/jobs/runner";
import { scheduledShadowRuntime } from "@/lib/automation/scheduled-shadow-runtime";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: NextRequest) {
  const auth = checkCronAuth(request, "cron/scheduled_shadow", { requireConfiguredSecret: true });
  if (!auth.ok) return auth.response;
  // No caller-provided times, targets, authority flags or catch-up identity.
  if (new URL(request.url).search || request.body !== null || request.headers.has("x-manual-trigger") || request.headers.has("x-cron-catchup"))
    return Response.json({ error: "INVALID_SHADOW_REQUEST" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  try {
    const result = await withJobTracing("scheduled_shadow", () => scheduledShadowRuntime().run());
    return result instanceof Response ? result : Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "SHADOW_UNAVAILABLE", executionAllowed: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

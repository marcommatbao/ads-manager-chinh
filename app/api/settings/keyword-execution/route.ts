import { tenantAwareCanAccessRoute } from '@/lib/rbac/tenant-access';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { boundedBody, reply, failure } from '@/lib/keyword-discovery/http';
import { fail, policySchema } from '@/lib/supervised-keywords/model';
import { keywordAuthority } from '@/lib/supervised-keywords/runtime';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
async function admin() {
  const user = await getCurrentUser();
  if (!user) return fail('UNAUTHORIZED', 401);
  if (user.role !== 'super_admin' || user.mustChangePassword || user.id.startsWith('seo_')) fail('FORBIDDEN', 403);
  if (!tenantAwareCanAccessRoute(user.role, '/settings/automation') || !tenantAwareCanAccessRoute(user.role, '/google-search')) fail('FORBIDDEN', 403);
  return user.id;
}
export async function GET() {
  try { await admin(); return reply({ success: true, policy: keywordAuthority().policy(), runtimeGate: 'EXECUTION_COORDINATION_UNVERIFIED' }); } catch (e) { return failure(e); }
}
const update = z.object({ expectedRevision: z.number().int().positive(), policy: policySchema.omit({ revision: true }).strict() }).strict();
export async function PUT(request: Request) {
  try {
    const actor = await admin();
    if (request.headers.get('origin') !== new URL(request.url).origin) fail('FORBIDDEN', 403);
    const p = update.safeParse(await boundedBody(request)); if (!p.success) return fail('INVALID_INPUT', 400);
    const policy = keywordAuthority().updatePolicy(p.data.expectedRevision, { ...p.data.policy, revision: p.data.expectedRevision + 1 }, actor, Date.now());
    return reply({ success: true, policy, runtimeGate: 'EXECUTION_COORDINATION_UNVERIFIED' });
  } catch (e) { return failure(e); }
}

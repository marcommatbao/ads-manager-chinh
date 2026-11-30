import { getCurrentUser } from '@/lib/auth';
import { tenantAwareCanAccessRoute } from '@/lib/rbac/tenant-access';
import { discoveryStore } from '@/lib/keyword-discovery/persistence';
import { policyChangeSchema } from '@/lib/keyword-discovery/policy';
import { DiscoveryError } from '@/lib/keyword-discovery/schema';
import { boundedBody, failure, reply } from '@/lib/keyword-discovery/http';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
async function admin() {
  const user = await getCurrentUser();
  if (!user) throw new DiscoveryError('UNAUTHORIZED', 401);
  if (user.role !== 'super_admin' || user.mustChangePassword || user.id.startsWith('seo_') || !tenantAwareCanAccessRoute(user.role, '/settings/automation') || !tenantAwareCanAccessRoute(user.role, '/google-search')) throw new DiscoveryError('FORBIDDEN', 403);
  return user.id;
}
export async function GET() {
  try { await admin(); return reply({ success: true, policy: await discoveryStore.policy() }); } catch (e) { return failure(e); }
}
export async function PUT(request: Request) {
  try {
    const actor = await admin();
    if (request.headers.get('origin') !== new URL(request.url).origin) throw new DiscoveryError('FORBIDDEN', 403);
    const parsed = policyChangeSchema.safeParse(await boundedBody(request));
    if (!parsed.success) throw new DiscoveryError('INVALID_INPUT', 400);
    return reply({ success: true, policy: await discoveryStore.updatePolicy(parsed.data.expectedRevision, parsed.data.policy, actor) });
  } catch (e) { return failure(e); }
}

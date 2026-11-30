import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { authorizeDiscovery } from '@/lib/keyword-discovery/access';
import { DiscoveryError } from '@/lib/keyword-discovery/schema';
import { readProvider } from '@/lib/keyword-discovery/provider';
import { listTargets, targetQuerySchema } from '@/lib/keyword-discovery/targets';
export const dynamic = 'force-dynamic';
export const maxDuration = 40;
export async function GET(request: NextRequest) {
  const requestId = crypto.randomUUID();
  const reply = (body: object, status: number) => NextResponse.json({ requestId, ...body }, { status, headers: { 'Cache-Control': 'private, no-store', ...(status === 429 ? { 'Retry-After': '60' } : {}) } });
  try {
    const user = await getCurrentUser();
    if (!user) return reply({ success: false, code: 'UNAUTHORIZED' }, 401);
    if (user.mustChangePassword) return reply({ success: false, code: 'FORBIDDEN' }, 403);
    const params = request.nextUrl.searchParams;
    if ([...params.keys()].length !== 2 || params.getAll('company').length !== 1 || params.getAll('campaignId').length !== 1) return reply({ success: false, code: 'INVALID_INPUT' }, 400);
    const parsed = targetQuerySchema.safeParse(Object.fromEntries(params));
    if (!parsed.success) return reply({ success: false, code: 'INVALID_INPUT' }, 400);
    authorizeDiscovery(user, parsed.data.company);
    return reply({ success: true, data: await listTargets(parsed.data, readProvider(parsed.data.company)) }, 200);
  } catch (e) {
    if (e instanceof DiscoveryError) return reply({ success: false, code: e.code }, e.status);
    return reply({ success: false, code: 'PROVIDER_UNAVAILABLE' }, 503);
  }
}

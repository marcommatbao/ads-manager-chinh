import { NextRequest } from 'next/server';
import { z } from 'zod';
import { discoveryActor, failure, reply, boundedBody } from '@/lib/keyword-discovery/http';
import { verifySession, assertBinding } from '@/lib/keyword-discovery/sessions';
import { discoveryStore } from '@/lib/keyword-discovery/persistence';
import { DiscoveryError } from '@/lib/keyword-discovery/schema';
export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };
const query = z.object({ company: z.string().min(1).max(64), revision: z.coerce.number().int().positive().optional() }).strict();
const selection = z.object({ company: z.string().min(1).max(64), expectedRevision: z.number().int().positive(), selectedIds: z.array(z.string().min(1).max(200)).max(5000) }).strict();
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) throw new DiscoveryError('INVALID_INPUT', 400);
    await discoveryActor(parsed.data.company);
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) throw new DiscoveryError('INVALID_INPUT', 400);
    const { session } = await verifySession(parsed.data.company, id, parsed.data.revision);
    return reply({ success: true, session });
  } catch (e) { return failure(e); }
}
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const parsed = selection.safeParse(await boundedBody(request));
    if (!parsed.success) throw new DiscoveryError('INVALID_INPUT', 400);
    const { company, expectedRevision, selectedIds } = parsed.data;
    const actor = await discoveryActor(company);
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) throw new DiscoveryError('INVALID_INPUT', 400);
    const { binding } = await verifySession(company, id);
    assertBinding(company, binding);
    const session = await discoveryStore.select(company, id, binding, expectedRevision, selectedIds, actor);
    assertBinding(company, binding);
    return reply({ success: true, session });
  } catch (e) { return failure(e); }
}

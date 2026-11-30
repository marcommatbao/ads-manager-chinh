import { z } from 'zod';
import { discoveryActor, boundedBody, reply, failure } from '@/lib/keyword-discovery/http';
import { verifySession, assertBinding } from '@/lib/keyword-discovery/sessions';
import { discoveryStore } from '@/lib/keyword-discovery/persistence';
import { DiscoveryError } from '@/lib/keyword-discovery/schema';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const input = z.object({ company: z.string().min(1).max(64), expectedRevision: z.number().int().positive() }).strict();
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const parsed = input.safeParse(await boundedBody(request));
    if (!parsed.success) throw new DiscoveryError('INVALID_INPUT', 400);
    const actor = await discoveryActor(parsed.data.company);
    if (request.headers.get('origin') !== new URL(request.url).origin) throw new DiscoveryError('FORBIDDEN', 403);
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) throw new DiscoveryError('INVALID_INPUT', 400);
    const { binding } = await verifySession(parsed.data.company, id);
    assertBinding(parsed.data.company, binding);
    const session = await discoveryStore.archive(parsed.data.company, id, binding, parsed.data.expectedRevision, actor);
    assertBinding(parsed.data.company, binding);
    return reply({ success: true, session });
  } catch (e) { return failure(e); }
}

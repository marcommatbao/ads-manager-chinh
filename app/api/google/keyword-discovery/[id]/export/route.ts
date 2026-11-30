import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { discoveryActor, failure } from '@/lib/keyword-discovery/http';
import { verifySession } from '@/lib/keyword-discovery/sessions';
import { exportSelected } from '@/lib/keyword-discovery/export';
import { DiscoveryError } from '@/lib/keyword-discovery/schema';
export const dynamic = 'force-dynamic';
const query = z.object({ company: z.string().min(1).max(64), revision: z.coerce.number().int().positive(), format: z.literal('csv').default('csv') }).strict();
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) throw new DiscoveryError('INVALID_INPUT', 400);
    await discoveryActor(parsed.data.company);
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) throw new DiscoveryError('INVALID_INPUT', 400);
    const { session } = await verifySession(parsed.data.company, id, parsed.data.revision);
    if (!session.selectedIds.length) throw new DiscoveryError('EMPTY_SELECTION', 422);
    return new NextResponse(exportSelected(session.snapshot, new Set(session.selectedIds), { sessionId: session.id, revision: session.revision, stale: session.stale, expiresAt: session.expiresAt, archived: session.archived, archivedAt: session.archivedAt }), { headers: { 'Content-Type': 'text/csv;charset=utf-8', 'Content-Disposition': `attachment; filename="keyword-discovery-r${session.revision}.csv"`, 'Cache-Control': 'private, no-store', 'X-Discovery-Stale': String(session.stale), 'X-Content-Type-Options': 'nosniff' } });
  } catch (e) { return failure(e); }
}

import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { authorizeDiscovery } from '@/lib/keyword-discovery/access';
import { discoverySchema, DiscoveryError } from '@/lib/keyword-discovery/schema';
import { createSession, currentBinding } from '@/lib/keyword-discovery/sessions';
import { discoveryStore } from '@/lib/keyword-discovery/persistence';
import { discoveryActor, failure, reply as jsonReply } from '@/lib/keyword-discovery/http';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
export async function POST(request: NextRequest) {
  const requestId = crypto.randomUUID();
  const reply = (body: object, status: number) => NextResponse.json({ requestId, ...body }, { status, headers: { 'Cache-Control': 'private, no-store', ...(status === 429 ? { 'Retry-After': '60' } : {}) } });
  try {
    const user = await getCurrentUser();
    if (user?.mustChangePassword) return reply({ success: false, code: 'FORBIDDEN' }, 403);
    if (!user) return reply({ success: false, code: 'UNAUTHORIZED' }, 401);
    // Bound parsing even when content-length is absent.
    const reader = request.body?.getReader();
    if (!reader) return reply({ success: false, code: 'INVALID_INPUT' }, 400);
    const chunks: Uint8Array[] = []; let size = 0;
    try { while (true) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > 8192) { await reader.cancel(); return reply({ success: false, code: 'INPUT_TOO_LARGE' }, 413); } chunks.push(value); } } finally { reader.releaseLock(); }
    let body: unknown;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply({ success: false, code: 'INVALID_INPUT' }, 400); }
    const parsed = discoverySchema.safeParse(body);
    if (!parsed.success) return reply({ success: false, code: 'INVALID_INPUT' }, 400);
    authorizeDiscovery(user, parsed.data.company);
    const session = await createSession(parsed.data, user.id);
    return reply({ success: true, data: session.snapshot, session }, 200);
  } catch (e) {
    if (e instanceof DiscoveryError) return reply({ success: false, code: e.code }, e.status);
    // Never send raw connector exceptions, credential fingerprints or tokens.
    return reply({ success: false, code: 'PROVIDER_UNAVAILABLE' }, 503);
  }
}

export async function GET(request: NextRequest) {
  try {
    const parsed = z.object({ company: z.string().min(1).max(64), includeArchived: z.enum(['true', 'false']).optional() }).strict().safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) throw new DiscoveryError('INVALID_INPUT', 400);
    const { company } = parsed.data;
    await discoveryActor(company);
    const data = await discoveryStore.list(company, currentBinding(company), parsed.data.includeArchived === 'true');
    return jsonReply({ success: true, data });
  } catch (e) { return failure(e); }
}

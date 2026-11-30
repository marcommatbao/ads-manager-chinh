import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { authorizeDiscovery } from './access';
import { DiscoveryError } from './schema';
export async function discoveryActor(company: string) {
  const user = await getCurrentUser();
  if (!user) throw new DiscoveryError('UNAUTHORIZED', 401);
  if (user.mustChangePassword) throw new DiscoveryError('FORBIDDEN', 403);
  authorizeDiscovery(user, company);
  return user.id;
}
export const reply = (data: object, status = 200) => NextResponse.json({ requestId: crypto.randomUUID(), ...data }, { status, headers: { 'Cache-Control': 'private, no-store', ...(status === 429 ? { 'Retry-After': '60' } : {}) } });
export function failure(error: unknown) { return reply({ success: false, code: error instanceof DiscoveryError ? error.code : 'DISCOVERY_UNAVAILABLE' }, error instanceof DiscoveryError ? error.status : 503); }
export async function boundedBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new DiscoveryError('INVALID_INPUT', 400);
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > 65536) { await reader.cancel(); throw new DiscoveryError('INPUT_TOO_LARGE', 413); } chunks.push(value); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new DiscoveryError('INVALID_INPUT', 400); }
  } finally { reader.releaseLock(); }
}

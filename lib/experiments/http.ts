import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { canAccessCompany, hasPermission } from '@/lib/permissions';
import { isCompany } from '@/lib/companies/registry';
import { RegistryError, fail } from './model';
export async function authorize(company: string, write = false) {
  const user = await getCurrentUser();
  if (!user) return fail(401, 'Unauthorized');
  if (!isCompany(company)) return fail(400, 'Invalid company');
  if (user.mustChangePassword || !canAccessCompany(user, company) || (write && !hasPermission(user.role, 'can_edit'))) return fail(403, 'Forbidden');
  return user;
}
export async function boundedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return fail(400, 'Body required');
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > 12000) { await reader.cancel(); return fail(413, 'Body too large'); }
      chunks.push(value);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return fail(400, 'Invalid JSON'); }
  } finally { reader.releaseLock(); }
}
export function errorResponse(error: unknown) {
  return NextResponse.json({ success: false, error: error instanceof RegistryError ? error.message : 'Registry unavailable' }, { status: error instanceof RegistryError ? error.status : 503, headers: { 'Cache-Control': 'no-store' } });
}

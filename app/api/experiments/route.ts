import { NextRequest, NextResponse } from 'next/server';
import path from 'node:path';
import { createSchema, updateSchema, fail } from '@/lib/experiments/model';
import { ExperimentStore, view } from '@/lib/experiments/store';
import { authorize, boundedBody, errorResponse } from '@/lib/experiments/http';
import { getDraft } from '@/lib/creative-brief/store';
import { withFileLock } from '@/lib/file-lock';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const response = (data: unknown) => NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
// This lock is identical to the existing brief writer lock; do not mutate that store.
const briefLock = path.join(process.cwd(), 'data', 'creative-brief-drafts.json');
export async function GET(request: NextRequest) {
  try {
    const company = request.nextUrl.searchParams.get('company') ?? '';
    const briefId = request.nextUrl.searchParams.get('briefId') ?? '';
    await authorize(company);
    if (!/^[a-zA-Z0-9_.:-]{1,100}$/.test(briefId)) fail(400, 'Brief required');
    const brief = getDraft(briefId);
    if (!brief || brief.input.company !== company) fail(404, 'Brief not found');
    const store = new ExperimentStore();
    try {
      const records = store.list(company, briefId);
      return response({ records: records.map(r => ({ ...view(r), history: store.history(r.id, company).map(view) })), partial: records.some(r => r.spec.briefHash !== brief.contentHash || r.spec.briefRevision !== brief.revision) });
    } finally { store.close(); }
  } catch (error) { return errorResponse(error); }
}
export async function POST(request: NextRequest) {
  try {
    // Authenticate before consuming input; authorize requested scope before any source/store access.
    const { getCurrentUser } = await import('@/lib/auth');
    if (!await getCurrentUser()) fail(401, 'Unauthorized');
    const raw = await boundedBody(request);
    const parsed = raw?.action === 'create' ? createSchema.safeParse(raw) : updateSchema.safeParse(raw);
    if (!parsed.success) fail(400, 'Invalid experiment request');
    const body = parsed.data;
    const company = body.action === 'create' ? body.spec.company : body.company;
    const user = await authorize(company, true);
    return await withFileLock(briefLock, async () => {
      const store = new ExperimentStore();
      try {
        const record = body.action === 'create'
          ? store.create(body.spec, user.id, () => getDraft(body.spec.briefId))
          : store.update(body.id, company, body.expectedRevision, body.hypothesisHash, user.id, spec => getDraft(spec.briefId), body.action === 'observe' ? body.observation : undefined);
        return response({ record: view(record) });
      } finally { store.close(); }
    });
  } catch (error) { return errorResponse(error); }
}

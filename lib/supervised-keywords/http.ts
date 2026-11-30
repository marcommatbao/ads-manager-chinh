import { z } from 'zod';
import { boundedBody, failure, reply } from '@/lib/keyword-discovery/http';
import { fail } from './model';
import { publicApproval as publicView } from './service';
import { keywordService } from './runtime';
const company = z.string().min(1).max(64);
const preflight = z.object({ company, expectedRevision: z.number().int().positive() }).strict();
const reference = z.object({ company, approvalId: z.string().uuid(), hash: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const approve = reference.extend({ decision: z.enum(['approve', 'revoke']), confirmed: z.literal(true) }).strict();
const undo = reference.extend({ confirmed: z.literal(true) }).strict();
export type Action = 'preflight' | 'approve' | 'execute' | 'reconcile' | 'undo';
export async function handleKeywordAction(action: Action, request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params; if (!z.string().uuid().safeParse(id).success) fail('INVALID_INPUT', 400);
    // Cookie-authorized actions require same-origin browser requests (no CSRF via other origins).
    if (request.headers.get('origin') !== new URL(request.url).origin) fail('FORBIDDEN', 403);
    const body = await boundedBody(request);
    const service = keywordService();
    if (action === 'preflight') {
      const p = preflight.safeParse(body); if (!p.success) return fail('INVALID_INPUT', 400);
      return reply({ success: true, approval: publicView(await service.preflight(p.data.company, id, p.data.expectedRevision)) });
    }
    if (action === 'approve') {
      const p = approve.safeParse(body); if (!p.success) return fail('INVALID_INPUT', 400);
      return reply({ success: true, approval: publicView(await service.approve(p.data.company, id, p.data.approvalId, p.data.hash, p.data.decision === 'revoke')) });
    }
    const p = (action === 'undo' ? undo : reference).safeParse(body); if (!p.success) return fail('INVALID_INPUT', 400);
    return reply({ success: true, approval: publicView(await service[action](p.data.company, id, p.data.approvalId, p.data.hash)) });
  } catch (error) { return failure(error); }
}

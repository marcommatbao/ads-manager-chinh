import { handleKeywordAction } from '@/lib/supervised-keywords/http';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handleKeywordAction('preflight', request, context);
}

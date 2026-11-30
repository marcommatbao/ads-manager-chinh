import { handle } from '@/lib/supervised-meta/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request: Request,context: {params:Promise<{action:string}>}) { return handle((await context.params).action,request); }

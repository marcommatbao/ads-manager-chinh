import { z } from 'zod';
import { MetaPauseError, fail, sourceSchema, targetSchema } from './model';
import { metaService } from './runtime';
import { publicApproval } from './service';
export const reply=(body: unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export function failure(e: unknown) { return reply({success:false,error:e instanceof MetaPauseError ? e.code : 'META_PAUSE_UNAVAILABLE'},e instanceof MetaPauseError ? e.status : 503); }
export async function body(request: Request) {
  if(request.headers.get('origin')!==new URL(request.url).origin) fail('FORBIDDEN',403);
  if(!request.headers.get('content-type')?.startsWith('application/json')) fail('INVALID_INPUT',400);
  const reader=request.body?.getReader(); if(!reader) fail('INVALID_INPUT',400); const chunks:Uint8Array[]=[]; let size=0;
  try { while(true) {const r=await reader.read(); if(r.done) break; size+=r.value.byteLength; if(size>16384) {await reader.cancel(); fail('BODY_TOO_LARGE',413);} chunks.push(r.value); } } finally {reader.releaseLock();}
  try {return JSON.parse(Buffer.concat(chunks).toString('utf8'));} catch {return fail('INVALID_INPUT',400);}
}
const ref=z.object({company:z.string().min(1).max(64),id:z.string().uuid(),hash:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
const preflight=z.object({target:targetSchema,source:sourceSchema,session:z.string().uuid(),revision:z.number().int().positive()}).strict();
export async function handle(action: string,request: Request) {
  try {
    const input=await body(request), service=metaService();
    if(action==='preflight') {const p=preflight.safeParse(input); if(!p.success) fail('INVALID_INPUT',400); return reply({success:true,approval:publicApproval(await service.preflight(p.data.target,p.data.source,p.data.session,p.data.revision))});}
    if(!['approve','revoke','execute','undo','reconcile','status'].includes(action)) fail('NOT_FOUND',404);
    const schema=['approve','revoke','undo'].includes(action) ? ref.extend({confirmed:z.literal(true)}).strict() : ref;
    const p=schema.safeParse(input); if(!p.success) fail('INVALID_INPUT',400); const {company,id,hash}=p.data;
    const r=action==='approve'||action==='revoke' ? await service.approve(company,id,hash,action==='revoke') : action==='execute'||action==='undo' ? await service.execute(company,id,hash,action==='undo') : action==='reconcile' ? await service.reconcile(company,id,hash) : await service.get(company,id,hash);
    return reply({success:true,approval:publicApproval(r)});
  } catch(e) {return failure(e);}
}

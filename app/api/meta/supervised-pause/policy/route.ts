import { z } from 'zod';
import { body, failure, reply } from '@/lib/supervised-meta/http';
import { fail, policySchema } from '@/lib/supervised-meta/model';
import { knownTarget, metaAuthority, policyAdmin } from '@/lib/supervised-meta/runtime';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const update=z.object({expectedRevision:z.number().int().positive(),policy:policySchema.omit({revision:true}).strict()}).strict();
export async function GET() {try {await policyAdmin(); return reply({success:true,policy:metaAuthority().policy(),runtimeGate:'RUNTIME_UNVERIFIED'});} catch(e) {return failure(e);} }
export async function PUT(request: Request) {
  try {const actor=await policyAdmin(), p=update.safeParse(await body(request)); if(!p.success) fail('INVALID_INPUT',400);
    for(const target of p.data.policy.targets) await knownTarget(target);
    if(new Set(p.data.policy.targets.map(t=>JSON.stringify(t))).size!==p.data.policy.targets.length) fail('DUPLICATE_TARGET',400);
    const policy=metaAuthority().updatePolicy(p.data.expectedRevision,{...p.data.policy,revision:p.data.expectedRevision+1},actor,Date.now());
    return reply({success:true,policy,runtimeGate:'RUNTIME_UNVERIFIED'});
  } catch(e) {return failure(e);}
}

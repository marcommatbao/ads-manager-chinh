import { getCurrentUser, type SessionUser } from '@/lib/auth';
import { canAccessCompany, getCompaniesForRole, hasPermission } from '@/lib/permissions';
import { isCompany } from '@/lib/companies/registry';
import { companyToTenantId } from '@/lib/tenants/resolver';
import { buildAccessContext, canPerform, tenantAwareCanAccessRoute } from '@/lib/rbac/tenant-access';
import { fail, type Target } from './model';
import { MetaAuthority } from './store';
import { SupervisedMeta } from './service';
import { metaPauseAdapter, type Discovery } from './adapter';
import { metaCurrentReader } from './current';
export function authorizeMeta(user: SessionUser, company: string) {
  if(!isCompany(company)) fail('INVALID_COMPANY',400);
  if(user.mustChangePassword || user.id.startsWith('seo_') || !canAccessCompany(user,company) || !hasPermission(user.role,'can_edit')) fail('FORBIDDEN',403);
  const tenant=companyToTenantId(company); if(!tenant) fail('FORBIDDEN',403);
  const ctx=buildAccessContext({...user,companies:getCompaniesForRole(user)},tenant);
  if(!canPerform(ctx,'module.read') || !tenantAwareCanAccessRoute(user.role,'/campaigns',tenant)) fail('FORBIDDEN',403);
}
export async function metaActor(company: string) { const u=await getCurrentUser(); if(!u) return fail('UNAUTHORIZED',401); authorizeMeta(u,company); return u.id; }
export async function policyAdmin() { const u=await getCurrentUser(); if(!u) return fail('UNAUTHORIZED',401); if(u.role!=='super_admin' || u.mustChangePassword || u.id.startsWith('seo_') || !tenantAwareCanAccessRoute(u.role,'/settings/automation') || !tenantAwareCanAccessRoute(u.role,'/campaigns')) fail('FORBIDDEN',403); return u.id; }
export async function knownTarget(t: Target) { await metaActor(t.company); return fail('ACCOUNT_MAPPING_UNVERIFIED',503); }
// No independent company/account connection registry exists in the current source.
const discover:Discovery=async()=>null;
let authority: MetaAuthority|undefined;
export function metaAuthority() { return authority ??= new MetaAuthority(); }
export function metaService() { return new SupervisedMeta({store:metaAuthority(),authorize:metaActor,
  adapter:metaPauseAdapter(discover,metaCurrentReader(discover)),
  // No staged Ads target, shared coordinator, conditional provider contract, or receipt attested.
  // Intentionally no environment variable, policy option, request field, or setter bypass.
  gate:async()=>null,
}); }

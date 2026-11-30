import type { SessionUser } from '@/lib/auth';
import { canAccessCompany, getCompaniesForRole } from '@/lib/permissions';
import { isCompany } from '@/lib/companies/registry';
import { companyToTenantId } from '@/lib/tenants/resolver';
import { buildAccessContext, canPerform, tenantAwareCanAccessRoute } from '@/lib/rbac/tenant-access';
import { DiscoveryError } from './schema';
export function authorizeDiscovery(user: SessionUser, company: string) {
  if (!isCompany(company)) throw new DiscoveryError('INVALID_COMPANY', 400);
  if (!canAccessCompany(user, company)) throw new DiscoveryError('FORBIDDEN', 403);
  const tenant = companyToTenantId(company);
  if (!tenant) throw new DiscoveryError('FORBIDDEN', 403);
  // Expand ALL only after the canonical role/company intersection, locally.
  // Do not change global tenant semantics or trust a client-supplied membership.
  const ctx = buildAccessContext({ ...user, companies: getCompaniesForRole(user) }, tenant);
  if (!canPerform(ctx, 'module.read') || !tenantAwareCanAccessRoute(user.role, '/google-search', tenant)) throw new DiscoveryError('FORBIDDEN', 403);
}

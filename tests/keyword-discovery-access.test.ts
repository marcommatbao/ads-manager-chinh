import { it, expect, vi } from 'vitest';
import type { SessionUser } from '@/lib/auth';
import { authorizeDiscovery } from '@/lib/keyword-discovery/access';
import { tenantAwareCanAccessRoute } from '@/lib/rbac/tenant-access';
vi.mock('@/lib/companies/registry', () => ({ isCompany: (c: string) => ['MBC', 'MBI'].includes(c), companyIds: () => ['MBC', 'MBI'] }));
vi.mock('@/lib/tenants/resolver', () => ({ companyToTenantId: (c: string) => c.toLowerCase(), tenantIdToCompany: (t: string) => t.toUpperCase() }));
vi.mock('@/lib/rbac/tenant-access', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/rbac/tenant-access')>(), tenantAwareCanAccessRoute: vi.fn(() => true) }));
const user = (role: SessionUser['role'], companies: string[] = ['ALL']): SessionUser => ({ id: 'fixture', name: 'Fixture', email: 'fixture@example.invalid', role, companies });
it('enforces legacy and generic role/company intersections before module capability', () => {
  for (const role of ['admin_mbc', 'viewer_mbc'] as const) { expect(() => authorizeDiscovery(user(role), 'MBC')).not.toThrow(); expect(() => authorizeDiscovery(user(role), 'MBI')).toThrow(); }
  for (const role of ['admin_mbi', 'viewer_mbi'] as const) { expect(() => authorizeDiscovery(user(role), 'MBI')).not.toThrow(); expect(() => authorizeDiscovery(user(role), 'MBC')).toThrow(); }
  for (const role of ['admin', 'viewer', 'super_admin'] as const) expect(() => authorizeDiscovery(user(role), 'MBI')).not.toThrow();
  for (const role of ['admin', 'viewer'] as const) { expect(() => authorizeDiscovery(user(role, []), 'MBC')).toThrow(); expect(() => authorizeDiscovery(user(role, ['MBC']), 'MBI')).toThrow(); }
  for (const company of ['', 'mbc', 'ALL', 'unknown']) expect(() => authorizeDiscovery(user('super_admin'), company)).toThrow();
});
it('respects disabled/denied module route even for platform admin', () => {
  vi.mocked(tenantAwareCanAccessRoute).mockReturnValueOnce(false);
  expect(() => authorizeDiscovery(user('super_admin'), 'MBC')).toThrow('FORBIDDEN');
});

import { beforeEach, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({actor:vi.fn(),service:{approve:vi.fn(),preflight:vi.fn(),execute:vi.fn()},user:vi.fn(),company:vi.fn(()=>true),route:vi.fn(()=>true),permission:vi.fn(()=>true),capability:vi.fn(()=>true)}));
vi.mock('@/lib/auth',()=>({getCurrentUser:mocks.user}));
vi.mock('@/lib/permissions',()=>({canAccessCompany:mocks.company,getCompaniesForRole:()=>['MBC'],hasPermission:mocks.permission}));
vi.mock('@/lib/companies/registry',async importOriginal=>({...await importOriginal<typeof import('@/lib/companies/registry')>(),isCompany:(c:string)=>c==='MBC'}));
vi.mock('@/lib/tenants/resolver',()=>({companyToTenantId:()=> 'mbc'}));
vi.mock('@/lib/rbac/tenant-access',()=>({buildAccessContext:()=>({}),canPerform:mocks.capability,tenantAwareCanAccessRoute:mocks.route}));
import { authorizeMeta, policyAdmin } from '@/lib/supervised-meta/runtime';
import { handle, failure } from '@/lib/supervised-meta/http';
import type { SessionUser } from '@/lib/auth';
const user={id:'user',name:'User',email:'fixture@example.invalid',role:'super_admin',companies:['MBC']} as SessionUser;
beforeEach(()=>{vi.clearAllMocks();mocks.user.mockResolvedValue(user);mocks.company.mockReturnValue(true);mocks.route.mockReturnValue(true);mocks.permission.mockReturnValue(true);mocks.capability.mockReturnValue(true);});
it('policy requires current super_admin plus module/settings access',async()=>{expect(await policyAdmin()).toBe('user');mocks.user.mockResolvedValue({...user,role:'admin_mbc'});await expect(policyAdmin()).rejects.toMatchObject({code:'FORBIDDEN'});mocks.user.mockResolvedValue(user);mocks.route.mockReturnValue(false);await expect(policyAdmin()).rejects.toMatchObject({code:'FORBIDDEN'});});
it('read authorization rejects unknown company and independently current membership/module/permission',()=>{expect(()=>authorizeMeta(user,'UNKNOWN')).toThrow();mocks.company.mockReturnValue(false);expect(()=>authorizeMeta(user,'MBC')).toThrow();mocks.company.mockReturnValue(true);mocks.route.mockReturnValue(false);expect(()=>authorizeMeta(user,'MBC')).toThrow();mocks.route.mockReturnValue(true);mocks.permission.mockReturnValue(false);expect(()=>authorizeMeta(user,'MBC')).toThrow();});
function request(data:unknown,origin='https://app.invalid'){return new Request('https://app.invalid/api/meta/supervised-pause/approve',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(data)});}
it('HTTP requires same origin, explicit human approval, no raw operations/metrics or booleans',async()=>{
  const ref={company:'MBC',id:'11111111-1111-4111-8111-111111111111',hash:'a'.repeat(64)};
  expect((await handle('approve',request({...ref,confirmed:true},'https://evil.invalid'))).status).toBe(403);
  expect((await handle('approve',request(ref))).status).toBe(400);
  expect((await handle('approve',request({...ref,confirmed:true,runtimeVerified:true}))).status).toBe(400);
  expect((await handle('create',request({...ref,operations:[]}))).status).toBe(404);
});
it('never returns provider exceptions or secrets',async()=>{const r=failure(new Error('access_token=secret fixture'));expect(await r.text()).not.toContain('secret');expect(r.status).toBe(503);});

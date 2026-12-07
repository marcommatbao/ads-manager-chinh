import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { Socket } from 'node:net';
import { renderToStaticMarkup } from 'react-dom/server';
const state = vi.hoisted(() => {
  vi.stubEnv('AUTH_SECRET', 'readiness-fixture-only-signing-key-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx');
  vi.stubEnv('NEXTAUTH_SECRET', '');
  return { token: '', locale: 'en', role: 'super_admin', cookieReads: 0, change: undefined as undefined | (() => void) };
});
vi.mock('next/headers', () => ({ cookies: async () => { state.cookieReads++; if (state.cookieReads === 3) state.change?.(); return { get: () => state.token ? { value: state.token } : undefined }; } }));
vi.mock('../lib/login-domain', () => ({ isAllowedLoginEmail: (email: string) => email.endsWith('@matbao.com') }));
vi.mock('../lib/automation/google-budget-transport', () => { throw Error('PROVIDER_IMPORT_FORBIDDEN'); });
vi.mock('../lib/automation/google-budget-evidence', () => { throw Error('PROVIDER_IMPORT_FORBIDDEN'); });
vi.mock('../lib/team', () => { throw Error('TEAM_INITIALIZATION_FORBIDDEN'); });
vi.mock('../components/SessionProvider', () => ({ useSession: () => ({ loading: false, user: { id: 'human', role: state.role } }) }));
vi.mock('../lib/i18n/client', () => ({ useLocale: () => state.locale }));
import { createSessionToken, type SessionUser } from '../lib/auth';
import { POST } from '../app/api/automation/execution-readiness/route';
import { openIntegratedBudgetComposition } from '../lib/automation/integrated-budget';
import { enrollmentPaths, prepareBudgetEnrollmentOffline } from '../lib/automation/budget-enrollment';
import ExecutionReadinessPanel from '../components/settings/ExecutionReadinessPanel';
const user: SessionUser = { id: 'human', name: 'Fixture', email: 'fixture@matbao.com', role: 'super_admin', companies: ['MBC'] };
const repo = process.cwd();
let root: string;
function member(extra = {}) { return { ...user, company_access: ['MBC'], status: 'active', is_active: true, session_version: 0, ...extra }; }
function members(value = member()) { writeFileSync(join(root, 'data/team-members.json'), JSON.stringify([value])); }
function request(body: unknown = {}, headers = {}) { return new Request('https://ads.example/api/automation/execution-readiness', { method: 'POST', headers: { host: 'ads.example', origin: 'https://ads.example', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); }
function enroll() { const p = prepareBudgetEnrollmentOffline(root, [{ company: 'MBC', accountId: '1' }], 'fixture'); renameSync(p.candidatePath, enrollmentPaths().database); renameSync(p.markerCandidatePath, enrollmentPaths().marker); }
function files() { return { data: readdirSync(join(root, 'data')), operations: readdirSync(join(root, 'operations')) }; }
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'readiness-')); mkdirSync(join(root, 'data')); mkdirSync(join(root, 'operations'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.spyOn(Socket.prototype, 'connect').mockImplementation(() => { throw Error('NETWORK_FORBIDDEN'); });
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => { throw Error('NETWORK_FORBIDDEN'); });
  state.token = createSessionToken(user); state.cookieReads = 0; state.change = undefined; state.role = 'super_admin'; state.locale = 'en'; members();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });
it('actual handler inspects missing stores without creating files or acquiring provider credentials', async () => {
  const before = files(); const res = await POST(request()); const body = await res.json();
  expect(res.status).toBe(200); expect(res.headers.get('cache-control')).toBe('no-store');
  expect(body.local).toEqual({ database: 'missing', marker: 'missing', schema: 'not_checked', enrollment: 'unverified' });
  expect(body.executionAllowed).toBe(false); expect(body.status).toBe('integration_blocked');
  expect(body.blockers).toEqual(['canonical_mount_shared_across_all_writers_unqualified', 'runtime_rest_proxy_single_attempt_unqualified', 'outside_writer_exclusion_unqualified', 'exact_business_canary_scope_not_supplied']);
  expect(files()).toEqual(before); expect(fetch).not.toHaveBeenCalled();
});
it('positive local diagnostics remain blocked, bounded and sanitized without changing ledger or marker', async () => {
  enroll(); const before = files(); const ledger = readFileSync(enrollmentPaths().database); const marker = readFileSync(enrollmentPaths().marker);
  const res = await POST(request()); const text = await res.text(); const body = JSON.parse(text);
  expect(body.local).toEqual({ database: 'available', marker: 'available', schema: 'compatible', enrollment: 'domain_verified' });
  expect(body.executionAllowed).toBe(false); expect(text.length).toBeLessThan(1000);
  for (const secret of [root, 'fixture', 'human', 'accountId', 'company', 'token', 'epoch', 'amount']) expect(text).not.toContain(secret);
  expect(files()).toEqual(before); expect(readFileSync(enrollmentPaths().database)).toEqual(ledger); expect(readFileSync(enrollmentPaths().marker)).toEqual(marker); expect(fetch).not.toHaveBeenCalled();
});
it.each(['extra_schema', 'wal_header', 'sidecar', 'symlink', 'bad_marker'])('rejects unsafe or undeclared local state: %s', async kind => {
  enroll(); const paths = enrollmentPaths();
  if (kind === 'extra_schema') { const db = new DatabaseSync(paths.database); db.exec('CREATE TABLE undeclared (id TEXT)'); db.close(); }
  if (kind === 'wal_header') { const bytes = readFileSync(paths.database); bytes[18] = 2; bytes[19] = 2; writeFileSync(paths.database, bytes); }
  if (kind === 'sidecar') writeFileSync(paths.database + '-journal', 'fixture');
  if (kind === 'symlink') { renameSync(paths.database, paths.database + '.original'); symlinkSync(paths.database + '.original', paths.database); }
  if (kind === 'bad_marker') writeFileSync(paths.marker, 'bad');
  const before = files(); const body = await (await POST(request())).json();
  expect(body.local.schema).toBe(kind === 'extra_schema' ? 'incompatible' : 'not_checked'); expect(body.local.enrollment).toBe('unverified'); expect(body.executionAllowed).toBe(false); expect(files()).toEqual(before);
});
it.each(['missing', 'tampered', 'revoked', 'role', 'password', 'seo'])('rejects %s authorization before inspection', async kind => {
  if (kind === 'missing') state.token = '';
  if (kind === 'tampered') state.token += 'x';
  if (kind === 'revoked') members(member({ session_version: 1 }));
  if (kind === 'role') members(member({ role: 'admin' }));
  if (kind === 'password') members(member({ must_change_password: true }));
  if (kind === 'seo') state.token = createSessionToken({ ...user, id: 'seo_fixture' });
  const res = await POST(request()); expect([401, 403]).toContain(res.status); expect(await res.json()).not.toHaveProperty('local');
});
it.each(['revoke', 'role', 'cookie', 'subject'])('revalidates same signed cookie and current member after probe: %s', async kind => {
  state.change = () => {
    if (kind === 'revoke') members(member({ session_version: 1 }));
    if (kind === 'role') members(member({ role: 'admin' }));
    if (kind === 'cookie') state.token = 'replacement';
    if (kind === 'subject') members(member({ id: 'other' }));
  };
  const res = await POST(request()); expect([401, 403]).toContain(res.status); expect(await res.json()).not.toHaveProperty('local');
});
it.each([{ origin: 'https://evil.example' }, { host: 'other.example' }, { 'content-type': 'text/plain' }, { 'sec-fetch-site': 'cross-site' }, { origin: 'null' }])('rejects CSRF %j', async headers => { expect((await POST(request({}, headers))).status).toBe(403); });
it.each([{ path: '/tmp/arbitrary' }, { company: 'MBC', accountId: '1' }, { runtimeVerified: true }, { execute: true }, null])('accepts no client target or authority %j', async body => { expect((await POST(request(body))).status).toBe(400); });
it('bounds actual streamed bytes regardless of declared length and rejects malformed JSON', async () => {
  expect((await POST(request({ padding: 'x'.repeat(8192) }, { 'content-length': '1' }))).status).toBe(413);
  const req = request(); Object.defineProperty(req, 'body', { value: new Blob(['{']).stream() }); expect((await POST(req)).status).toBe(400);
});
it('limits total body time to five seconds and does not await stream cancellation', async () => {
  vi.useFakeTimers(); const cancel = vi.fn(() => new Promise<void>(() => {}));
  const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('{')); }, cancel });
  const req = request(); Object.defineProperty(req, 'body', { value: stream });
  const pending = POST(req); await vi.advanceTimersByTimeAsync(5001); const res = await pending;
  expect(res.status).toBe(504); expect(await res.json()).toEqual({ error: 'BODY_READ_TIMEOUT', executionAllowed: false }); expect(cancel).toHaveBeenCalledOnce(); expect(stream.locked).toBe(false);
});
it('sanitizes missing member storage errors without initializing it', async () => {
  rmSync(join(root, 'data/team-members.json')); const res = await POST(request()); expect(res.status).toBe(503); expect(await res.json()).toEqual({ error: 'READINESS_UNAVAILABLE', executionAllowed: false }); expect(readdirSync(join(root, 'data'))).toEqual([]);
});
it('static panel is bilingual, Admin only and never starts an inspection during rendering', () => {
  expect(renderToStaticMarkup(<ExecutionReadinessPanel />)).toContain('Inspect read-only');
  state.locale = 'vi'; expect(renderToStaticMarkup(<ExecutionReadinessPanel />)).toContain('Kiểm tra chỉ đọc');
  state.role = 'admin'; expect(renderToStaticMarkup(<ExecutionReadinessPanel />)).toBe(''); expect(fetch).not.toHaveBeenCalled();
});

it('mounts the click-only panel with collapsed details and no automatic fetch', () => {
  const source = readFileSync(join(repo, 'components/settings/ExecutionReadinessPanel.tsx'), 'utf8');
  expect(source).not.toMatch(/useEffect|setInterval|<details[^>]*\bopen/);
  expect(source).toContain('onClick={() => void inspect()}');
  expect(source).toContain("body: '{}'");
  expect(readFileSync(join(repo, 'app/(dashboard)/settings/automation/page.tsx'), 'utf8')).toContain('<ExecutionReadinessPanel />');
});

it('production dispatch stays blocked before provider acquisition even with a forged receiver readiness', async () => {
  const composition = await openIntegratedBudgetComposition();
  expect(await composition.dispatch('absent', 'a'.repeat(64), 100)).toMatchObject({ status: 'integration_blocked', executionAllowed: false });
  expect(await Reflect.apply(composition.dispatch, { readiness: () => ({ blockers: [] }) }, ['absent', 'a'.repeat(64), 100])).toMatchObject({ status: 'integration_blocked', executionAllowed: false });
  expect(files()).toEqual({ data: ['team-members.json'], operations: [] }); expect(fetch).not.toHaveBeenCalled();
});

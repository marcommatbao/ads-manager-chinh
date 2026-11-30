import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/companies/registry', () => ({ companyDef: (company: string) => ({ MBC: { domain: 'matbao.net' }, MBI: { domain: 'matbao.in' }, CUSTOM: { domain: 'customer.example' } } as Record<string, { domain: string }>)[company] ?? null }));
import { assessBriefDestination } from '@/lib/creative-brief/destination-evidence';
describe('destination evidence is company-scoped and never invents content alignment', () => {
  it.each(['https://matbao.net/hosting', 'https://www.matbao.net/hosting'])('approved host still requires content review: %s', url => {
    expect(assessBriefDestination('MBC', url, 'hosting')).toMatchObject({ alignment: 'unknown', reason: 'content_not_checked', productInPath: true });
  });
  it.each(['https://evilmatbao.net/hosting', 'https://matbao.net.attacker.example/hosting', 'https://matbao.in/hosting', 'http://matbao.net', 'https://user:secret@matbao.net', 'https://matbao.net:8443', 'not a URL'])('rejects unrelated or invalid destination: %s', url => {
    expect(assessBriefDestination('MBC', url, 'hosting').alignment).toBe('mismatch');
  });
  it('uses installation company domain rather than a hardcoded organization allowlist', () => {
    expect(assessBriefDestination('CUSTOM', 'https://customer.example/product', 'custom').alignment).toBe('unknown');
    expect(assessBriefDestination('missing', 'https://matbao.net/hosting', 'hosting').alignment).toBe('mismatch');
  });
});

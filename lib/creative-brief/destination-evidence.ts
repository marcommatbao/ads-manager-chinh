import { companyDef } from '@/lib/companies/registry';

/** Local URL evidence only. No network, content/offer verification or SEO score. */
export function assessBriefDestination(company: string, raw: string, product: string): { alignment: 'mismatch' | 'unknown'; reason: 'invalid_url' | 'unapproved_host' | 'content_not_checked'; productInPath: boolean } {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !companyDef(company)?.domain) return { alignment: 'mismatch', reason: 'invalid_url', productInPath: false };
    const domain = companyDef(company)!.domain.toLowerCase().replace(/\.$/, '');
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (host !== domain && !host.endsWith(`.${domain}`)) return { alignment: 'mismatch', reason: 'unapproved_host', productInPath: false };
    return { alignment: 'unknown', reason: 'content_not_checked', productInPath: url.pathname.toLowerCase().includes(product.toLowerCase().replace(/-/g, '')) };
  } catch { return { alignment: 'mismatch', reason: 'invalid_url', productInPath: false }; }
}

import { effectiveGoogleEnv } from '@/lib/settings/google-credentials';
import { gatewayConfig, gatewayHalfConfigured } from '@/lib/connect/gateway';
import { readConnect } from '@/lib/connect/store';
import { GOOGLE_CUSTOMER_IDS } from '@/lib/google-ads-client';
import type { DiscoveryInput } from '@/types/keyword-discovery';
import { digest, discoveryStore, type DiscoveryStore } from './persistence';
import { readContext } from './context';
import { readProvider, type ReadProvider } from './provider';
import { discover } from './service';
import { DiscoveryError } from './schema';
import { admitRead } from './admission';
async function verifyContext(provider: ReadProvider, input: DiscoveryInput) {
  const release = admitRead(provider.customerId, 'verification');
  try { return await readContext(provider, input); } finally { release(); }
}

/** Internal only: never serialize this digest to browser/export/log. */
export function currentBinding(company: string): string {
  if (gatewayHalfConfigured()) throw new DiscoveryError('CONNECTOR_UNAVAILABLE', 503);
  const customerId = String(GOOGLE_CUSTOMER_IDS[company] ?? '').replace(/-/g, '');
  if (!/^\d{10}$/.test(customerId)) throw new DiscoveryError('CONNECTOR_UNAVAILABLE', 503);
  const gateway = gatewayConfig();
  if (gateway) {
    const connection = readConnect().google;
    const account = connection?.accounts.find(a => a.company === company && a.customerId.replace(/-/g, '') === customerId);
    if (!connection?.connectionId || !account) throw new DiscoveryError('CONNECTOR_UNAVAILABLE', 503);
    return digest([company, customerId, gateway, connection.connectionId, connection.createdAt, account.loginCustomerId]);
  }
  const env = effectiveGoogleEnv();
  if (!env.GOOGLE_ADS_REFRESH_TOKEN || !env.GOOGLE_ADS_CLIENT_ID || !env.GOOGLE_ADS_CLIENT_SECRET) throw new DiscoveryError('CONNECTOR_UNAVAILABLE', 503);
  return digest([company, customerId, ...['GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_REFRESH_TOKEN', 'GOOGLE_ADS_DEVELOPER_TOKEN', 'GOOGLE_ADS_LOGIN_CUSTOMER_ID'].map(k => env[k] ?? '')]);
}
export function assertBinding(company: string, binding: string) {
  if (currentBinding(company) !== binding) throw new DiscoveryError('BINDING_CHANGED', 409);
}
export async function verifySession(company: string, id: string, revision?: number) {
  const binding = currentBinding(company);
  const session = await discoveryStore.get(company, id, binding, revision);
  // History is evidence only. Every reopen/save/export requires current provider parent/account access.
  await verifyContext(readProvider(company), session.snapshot.input);
  assertBinding(company, binding);
  return { session, binding };
}
export async function createSession(input: DiscoveryInput, actor: string, deps?: { store: DiscoveryStore; provider: ReadProvider; binding: () => string; collect?: typeof discover }) {
  const store = deps?.store ?? discoveryStore;
  const p = deps?.provider ?? readProvider(input.company);
  const bindingNow = deps?.binding ?? (() => currentBinding(input.company));
  const binding = bindingNow();
  // Cache never skips current target/permission/account verification.
  const current = await verifyContext(p, input);
  const key = digest([input, current.context, current.targeting.quality, current.targeting.reasons]);
  const cached = await store.cached(input.company, binding, key);
  const snapshot = cached?.snapshot ?? await (deps?.collect ?? discover)(input, p);
  if (snapshot.context.customerId !== p.customerId || bindingNow() !== binding) throw new DiscoveryError('BINDING_CHANGED', 409);
  // A cache hit creates an independent session/selection, preserving the actual source readAt.
  const result = await store.create(snapshot, binding, actor, key, cached?.expiresAt);
  if (bindingNow() !== binding) throw new DiscoveryError('BINDING_CHANGED', 409);
  return result;
}

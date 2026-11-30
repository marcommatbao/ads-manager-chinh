import type { DiscoverySnapshot } from '@/types/keyword-discovery';
/** Prefix formulas even after whitespace/control/BOM. Quote every cell and escape embedded quotes. */
export function csvCell(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (/^[\s\u0000-\u0020\u007f-\u009f\ufeff]*[=+\-@]/u.test(s) || /^[\t\r\n]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
/** Pure formatter. HTTP export passes only the server-stored immutable snapshot/selection. */
export function exportSelected(snapshot: DiscoverySnapshot, ids: ReadonlySet<string>, metadata?: { sessionId: string; revision: number; stale: boolean; expiresAt: string; archived?: boolean; archivedAt?: string }): string {
  const headers = ['company', 'customer_id', 'campaign_id', 'ad_group_id', 'from', 'to', 'read_at', 'currency', 'timezone', 'text', 'match', 'state', 'sources', 'observed_clicks', 'observed_conversions', 'observed_cost', 'historical_monthly_searches', 'historical_competition', 'historical_bid_low', 'historical_bid_high', 'close_variants', 'reasons', 'source_quality', 'limitations'];
  const rows = snapshot.candidates.filter(c => ids.has(c.id)).map(c => [snapshot.context.company, snapshot.context.customerId, snapshot.context.campaignId, snapshot.context.targetId, snapshot.input.from, snapshot.input.to, snapshot.readAt, snapshot.context.currency, snapshot.context.timezone, c.text, c.match, c.state, c.sources.join('|'), c.observed?.clicks, c.observed?.conversions, c.observed?.cost, c.historical?.avgMonthlySearches, c.historical?.competition, c.historical?.bidLow, c.historical?.bidHigh, c.historical?.closeVariants.join('|'), c.reasons.join('|'), JSON.stringify(snapshot.sources), snapshot.limitations.join('|')]);
  if (metadata) { headers.unshift('session_id', 'revision', 'stale', 'expires_at'); for (const row of rows) row.unshift(metadata.sessionId, metadata.revision, String(metadata.stale), metadata.expiresAt); if (metadata.archived !== undefined) { headers.unshift('archived', 'archived_at'); for (const row of rows) row.unshift(String(metadata.archived), metadata.archivedAt ?? ''); } }
  return '\ufeff' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}

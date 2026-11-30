import { z } from 'zod';
export const numericId = z.string().regex(/^[1-9]\d{0,19}$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(`${v}T00:00:00Z`); return Number.isFinite(+d) && d.toISOString().slice(0, 10) === v; });
export const discoverySchema = z.object({
  company: z.string().min(1).max(64), campaignId: numericId.describe('Google Search campaign ID containing targetId.'), targetId: numericId.describe('Google Search ad group ID under campaignId; not a campaign ID.'),
  from: date, to: date, seeds: z.array(z.string().trim().min(1).max(80).refine(v => !/[\u0000-\u001f\u007f]/.test(v))).max(20).default([]).describe('User seed strings (0–20, each 1–80 characters). Deduplicated before inventory keywords automatically expand the planned seeds to at most 20 total.'),
}).strict().refine(v => { const days = (Date.parse(v.to) - Date.parse(v.from)) / 86400000; return days >= 0 && days < 90 && v.to <= new Date().toISOString().slice(0, 10); }, { message: 'Invalid range (maximum 90 days)' });
export class DiscoveryError extends Error { constructor(public code: string, public status: number) { super(code); } }
/** Deliberately preserves punctuation, accents and Unicode compatibility forms. */
export const identity = (s: string) => s.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
export const nullableNumber = (v: unknown): number | null => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);

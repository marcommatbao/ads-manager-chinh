import { z } from 'zod';
/** Retention is a review/archive threshold, never permission to delete evidence. */
export const discoveryPolicySchema = z.object({
  revision: z.number().int().positive(),
  cacheMs: z.number().int().min(60_000).max(3_600_000),
  retentionMs: z.number().int().min(86_400_000).max(365 * 86_400_000),
}).strict();
export type DiscoveryPolicy = z.infer<typeof discoveryPolicySchema>;
export const defaultDiscoveryPolicy: DiscoveryPolicy = { revision: 1, cacheMs: 900_000, retentionMs: 30 * 86_400_000 };
export const policyChangeSchema = z.object({ expectedRevision: z.number().int().positive(), policy: discoveryPolicySchema.omit({ revision: true }) }).strict();

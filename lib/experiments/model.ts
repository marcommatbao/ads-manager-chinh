import { z } from 'zod';
import { createHash } from 'node:crypto';
const text = z.string().trim().min(1).max(400);
const key = z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(v); return Number.isFinite(+d) && d.toISOString().slice(0, 10) === v; });
export const rangeSchema = z.object({ start: day, end: day }).strict().refine(v => v.start <= v.end);
export const specSchema = z.object({
  company: key, briefId: key, briefRevision: z.number().int().nonnegative(), briefHash: z.string().regex(/^[a-f0-9]{64}$/),
  hypothesis: text, objective: text, metric: key, unit: key,
  design: z.enum(['observational', 'randomized']),
  baseline: z.object({ range: rangeSchema, reference: key, value: z.number().finite(), sample: z.number().int().positive().max(1e12) }).strict(),
  minSample: z.number().int().positive().max(1e12), minWindowDays: z.number().int().min(1).max(366),
  stopCriteria: text, confounders: z.array(text).max(12),
}).strict();
export const observationSchema = z.object({
  source: z.literal('user_reported'), reference: key, range: rangeSchema,
  metric: key, unit: key, value: z.number().finite(), sample: z.number().int().positive().max(1e12),
  comparable: z.boolean(), confounders: z.array(text).max(12), stopTriggered: z.boolean(),
}).strict();
export const createSchema = z.object({ action: z.literal('create'), spec: specSchema }).strict();
export const updateSchema = z.object({
  action: z.enum(['accept', 'observe']), company: key, id: z.string().uuid(), expectedRevision: z.number().int().positive(),
  hypothesisHash: z.string().regex(/^[a-f0-9]{64}$/), observation: observationSchema.optional(),
}).strict().superRefine((v, c) => { if ((v.action === 'observe') !== !!v.observation) c.addIssue({ code: 'custom', message: 'Observation required only for observe' }); });
export type Spec = z.infer<typeof specSchema>;
export type Observation = z.infer<typeof observationSchema>;
export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export class RegistryError extends Error { constructor(public status: number, message: string) { super(message); } }
export function fail(status: number, message: string): never { throw new RegistryError(status, message); }
export function days(range: {start: string; end: string}) { return (+new Date(range.end) - +new Date(range.start)) / 86400000 + 1; }
export function evaluate(spec: Spec, observation?: Observation, accepted = false) {
  const reasons: string[] = [];
  if (!accepted) reasons.push('hypothesis_not_accepted');
  if (!observation) reasons.push('missing_observation');
  if (observation) {
    if (!observation.comparable || observation.metric !== spec.metric || observation.unit !== spec.unit) reasons.push('not_comparable');
    if (spec.baseline.sample < spec.minSample || observation.sample < spec.minSample) reasons.push('insufficient_sample');
    if (days(spec.baseline.range) < spec.minWindowDays || days(observation.range) < spec.minWindowDays || days(spec.baseline.range) !== days(observation.range) || observation.range.start <= spec.baseline.range.end || observation.range.end > new Date().toISOString().slice(0, 10)) reasons.push('invalid_window');
    if (spec.confounders.length || observation.confounders.length) reasons.push('confounders_present');
    if (observation.stopTriggered) reasons.push('stop_triggered');
  }
  return { outcome: reasons.length ? 'inconclusive' as const : 'descriptive_only' as const, reasons, source: 'user_reported' as const, assignment: 'unverified' as const, causalClaim: false as const };
}

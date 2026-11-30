import { DiscoveryError } from './schema';
// Process-local only: one active read/account, 3 analyses and 30 current-context verifications/minute.
// Separate bounded verification allowance lets save/export/reopen recheck access without consuming Planner quota.
const admission = new Map<string, { active: boolean; starts: number[]; verifications: number[] }>();
export function admitRead(customerId: string, kind: 'analysis' | 'verification' = 'analysis'): () => void {
  const now = Date.now();
  for (const [key, value] of admission) if (!value.active && [...value.starts, ...value.verifications].every(t => now - t >= 60000)) admission.delete(key);
  const state = admission.get(customerId) ?? { active: false, starts: [], verifications: [] };
  state.starts = state.starts.filter(t => now - t < 60000);
  state.verifications = state.verifications.filter(t => now - t < 60000);
  const starts = kind === 'verification' ? state.verifications : state.starts;
  if (state.active || starts.length >= (kind === 'verification' ? 30 : 3)) throw new DiscoveryError('RATE_LIMITED', 429);
  state.active = true; starts.push(now); admission.set(customerId, state);
  return () => { state.active = false; };
}

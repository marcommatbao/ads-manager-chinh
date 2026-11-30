import { expect, it, vi } from 'vitest';
import { admitRead } from '@/lib/keyword-discovery/admission';
it('separates bounded access checks from Planner allowance while preserving mutual exclusion', () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
  const account = 'verification-admission-fixture';
  try {
    for (let i = 0; i < 3; i++) admitRead(account)();
    expect(() => admitRead(account)).toThrow('RATE_LIMITED');
    const release = admitRead(account, 'verification');
    expect(() => admitRead(account, 'verification')).toThrow('RATE_LIMITED'); release();
    for (let i = 1; i < 30; i++) admitRead(account, 'verification')();
    expect(() => admitRead(account, 'verification')).toThrow('RATE_LIMITED');
    clock.mockReturnValue(61001);
    admitRead(account)(); admitRead(account, 'verification')();
  } finally { clock.mockRestore(); }
});

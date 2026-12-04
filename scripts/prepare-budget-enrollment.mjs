// OFFLINE ONLY. Node 22: node --experimental-strip-types scripts/prepare-budget-enrollment.mjs ROOT OPERATOR COMPANY:ACCOUNT [...]
// Creates candidates/backup only; main publishes the pair while ALL users are stopped.
import { registerHooks } from 'node:module';
// Node's TS stripper does not resolve extensionless TS imports used by Next.
registerHooks({ resolve(specifier, context, nextResolve) {
  try { return nextResolve(specifier, context); }
  catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) return nextResolve(specifier + '.ts', context);
    throw error;
  }
} });
const { prepareBudgetEnrollmentOffline } = await import('../lib/automation/budget-enrollment.ts');
const [root, operator, ...pairs] = process.argv.slice(2);
if (!root || !operator || !pairs.length || pairs.some(p => !/^[a-zA-Z0-9_-]{1,100}:[1-9][0-9]{0,19}$/.test(p))) {
  throw Error('Usage: ROOT OPERATOR COMPANY:NORMALIZED_ACCOUNT [...] (offline candidates only)');
}
const accounts = pairs.map(p => { const [company, accountId] = p.split(':'); return { company, accountId }; });
console.log(JSON.stringify(prepareBudgetEnrollmentOffline(root, accounts, operator), null, 2));

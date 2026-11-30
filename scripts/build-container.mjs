// Container build phase timings; no environment values, credentials or command arguments logged.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const steps = [
  ['route-types', ['node_modules/next/dist/bin/next', 'typegen']],
  ['typecheck', ['node_modules/typescript/bin/tsc', '--project', 'tsconfig.json', '--noEmit', '--declarationMap', 'false', '--emitDeclarationOnly', 'false', '--tsBuildInfoFile', '.next/cache/.tsbuildinfo']],
  ['next-build', ['node_modules/next/dist/bin/next', 'build']],
  ['sanitize-artifact', ['scripts/sanitize-standalone.mjs']],
];
function memoryLimit() {
  try { const value = fs.readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim(); return /^\d+$/.test(value) ? value : 'unbounded_or_unknown'; }
  catch { return 'unknown'; }
}
const overall = Date.now();
console.log(JSON.stringify({ module: 'container-build', event: 'start', memoryLimitBytes: memoryLimit(), typeValidationEnabled: true }));
for (const [phase, args] of steps) {
  const start = Date.now();
  console.log(JSON.stringify({ module: 'container-build', phase, event: 'start', elapsedMs: start - overall }));
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });
  console.log(JSON.stringify({ module: 'container-build', phase, event: 'finish', durationMs: Date.now() - start, totalMs: Date.now() - overall, exitCode: result.status, signal: result.signal }));
  if (result.error || result.status !== 0) process.exit(result.status || 1);
}
console.log(JSON.stringify({ module: 'container-build', event: 'complete', durationMs: Date.now() - overall }));

// Remove runtime-only material from generated standalone root, never source data.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function sanitizeStandalone(projectRoot) {
  const project = fs.realpathSync(projectRoot);
  const generated = path.join(project, '.next', 'standalone');
  if (!fs.existsSync(generated)) throw new Error('STANDALONE_MISSING');
  if (fs.lstatSync(generated).isSymbolicLink() || fs.realpathSync(generated) !== generated) throw new Error('UNSAFE_ARTIFACT_PATH');
  if (!fs.existsSync(path.join(generated, 'server.js'))) throw new Error('STANDALONE_SERVER_MISSING');
  const names = fs.readdirSync(generated).filter(name => name === 'data' || name === '.claude' || name === '.env' || name.startsWith('.env.'));
  // Inspect every target before any removal. Never follow a generated symlink.
  for (const name of names) if (fs.lstatSync(path.join(generated, name)).isSymbolicLink()) throw new Error('UNSAFE_ARTIFACT_TARGET');
  for (const name of names) fs.rmSync(path.join(generated, name), { recursive: true, force: false });
  return { removed: names.length, runtimeDataIncluded: false };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(sanitizeStandalone(process.cwd())));
}

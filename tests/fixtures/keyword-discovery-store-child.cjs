/* eslint-disable @typescript-eslint/no-require-imports */
// Native child process, synthetic store only; never loads auth, env files, or provider.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const root = process.argv[2];
const ts = require(path.join(root, 'node_modules/typescript'));
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) { return resolve.call(this, name.startsWith('@/') ? path.join(root, name.slice(2)) : name, ...args); };
require.extensions['.ts'] = function (module, file) { module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file); };
const { DiscoveryStore } = require(path.join(root, 'lib/keyword-discovery/persistence.ts'));
const [file, id, company, binding, mode] = process.argv.slice(3);
const store = new DiscoveryStore(file);
(async () => {
  try {
    const result = mode === 'get' ? await store.get(company, id, binding) : await store.select(company, id, binding, 1, ['1'], 'child');
    process.stdout.write(JSON.stringify({ revision: result.revision, selectedIds: result.selectedIds }));
  } catch (e) { process.stdout.write(JSON.stringify({ code: e.code || 'FAILED' })); }
})();

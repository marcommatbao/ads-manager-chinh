/** Explicit OFFLINE operation. No environment reads or application/server imports. */
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const [confirmation, filePath, backupPath, operator, ...extra] = process.argv.slice(2);
if (confirmation !== "--offline-writers-stopped" || !filePath || !backupPath ||
    !isAbsolute(filePath) || !isAbsolute(backupPath) || dirname(filePath) !== dirname(backupPath) ||
    !/^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$/.test(operator ?? "") || extra.length) {
  console.error("Usage: node scripts/migrate-bounded-shadow.mjs --offline-writers-stopped /absolute/store.json /same-directory/unique-backup.json operator-reference");
  process.exitCode = 1;
} else {
  const temporary = await fs.mkdtemp(join(tmpdir(), "bounded-shadow-migration-"));
  try {
    const require = createRequire(import.meta.url);
    for (const name of ["locked-journal", "bounded-policy", "bounded-policy-store"]) {
      const source = await fs.readFile(new URL(`../lib/automation/${name}.ts`, import.meta.url), "utf8");
      const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
        .replaceAll('require("zod")', `require(${JSON.stringify(require.resolve("zod"))})`);
      await fs.writeFile(join(temporary, `${name}.cjs`), compiled.replace('require("./bounded-policy")', 'require("./bounded-policy.cjs")').replace('require("./locked-journal")', 'require("./locked-journal.cjs")'), { mode: 0o600 });
    }
    const { createBoundedPolicyDraftRepository } = require(join(temporary, "bounded-policy-store.cjs"));
    const repository = createBoundedPolicyDraftRepository({ filePath,
      // The operator's OS access plus explicit offline invocation is the authority here.
      // This callback never grants HTTP, provider, or standing execution authority.
      verifyDraftCaller: async () => ({ subjectRef: operator }) });
    await repository.migrateOffline({ confirmation: "OFFLINE_BACKUP_VERIFIED", backupPath }, null);
    console.log("Migration validated and published. Original journal and initialized marker backed up. No Ads changes.");
  } catch {
    // Do not dump filesystem contents/provider/configuration via error text.
    console.error("Offline migration failed. Preserve store, marker, lock and backup evidence; inspect with writers stopped. No automatic recovery.");
    process.exitCode = 1;
  } finally { await fs.rm(temporary, { recursive: true, force: true }); }
}

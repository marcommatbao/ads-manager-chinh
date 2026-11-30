import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { spawnSync } from 'node:child_process';
const roots:string[]=[];afterEach(()=>roots.splice(0).forEach(p=>fs.rmSync(p,{recursive:true,force:true})));
function fixture(failing=false){const root=fs.mkdtempSync(path.join(os.tmpdir(),'container-phases-'));roots.push(root);for(const f of ['node_modules/next/dist/bin/next','node_modules/typescript/bin/tsc','scripts/sanitize-standalone.mjs']){const p=path.join(root,f);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,failing&&f.includes('typescript')?'process.exit(7)':'process.exit(0)');}return root;}
it('logs distinct phase timing and keeps both type validation steps and sanitizer',()=>{
 const p=spawnSync(process.execPath,[path.resolve('scripts/build-container.mjs')],{cwd:fixture(),encoding:'utf8'});expect(p.status).toBe(0);const rows=p.stdout.trim().split('\n').map(s=>JSON.parse(s));expect(rows.filter(r=>r.event==='finish').map(r=>r.phase)).toEqual(['route-types','typecheck','next-build','sanitize-artifact']);expect(rows[0].typeValidationEnabled).toBe(true);expect(p.stdout).not.toMatch(/AUTH_SECRET|refresh_token|client_secret/);
});
it('fails immediately at a failed typecheck without compilation or sanitizing',()=>{
 const p=spawnSync(process.execPath,[path.resolve('scripts/build-container.mjs')],{cwd:fixture(true),encoding:'utf8'});expect(p.status).toBe(7);expect(p.stdout).toContain('"phase":"typecheck"');expect(p.stdout).not.toContain('"phase":"next-build"');
});

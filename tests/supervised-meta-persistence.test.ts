import { expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ts from 'typescript';
import { createRequire } from 'node:module';
import { fixture } from './supervised-meta-fixture';
import { MetaAuthority } from '@/lib/supervised-meta/store';
it('native processes compete for original authority claim; crash/reopen preserves claim and immutable hash',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'supervised-meta-')),file=path.join(dir,'authority.sqlite');
  const f=fixture(file);let closed=false;
  try {
    const r=await f.approved();
    // Transpile original sources for native subprocess loading; no alternate SQL implementation.
    for(const name of ['model','store']) {const source=readFileSync(path.join(process.cwd(),`lib/supervised-meta/${name}.ts`),'utf8');writeFileSync(path.join(dir,`${name}.js`),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);}
    // zod is resolved from this workspace, without installation or loading the app.
    const zod=createRequire(import.meta.url).resolve('zod');
    const model=path.join(dir,'model.js');writeFileSync(model,readFileSync(model,'utf8').replace('require("zod")',`require(${JSON.stringify(zod)})`));
    const child=path.join(dir,'claim.cjs');writeFileSync(child,`const {MetaAuthority}=require('./store.js'); const s=new MetaAuthority(process.argv[2]);try{s.claim(process.argv[3],'MBC',process.argv[4],'actor',Number(process.argv[5]));process.stdout.write('claimed');}catch{process.stdout.write('blocked');}finally{s.close();}`);
    const run=promisify(execFile);const results=await Promise.all([1,2].map(()=>run(process.execPath,[child,file,r.plan.id,r.hash,String(r.plan.createdAt)])));
    expect(results.map(x=>x.stdout).sort()).toEqual(['blocked','claimed']);
    f.store.close();closed=true; const reopened=new MetaAuthority(file);
    try {expect(reopened.get(r.plan.id,'MBC').state).toBe('claimed');expect(()=>reopened.claim(r.plan.id,'MBC',r.hash,'actor',r.plan.createdAt)).toThrow();expect(()=>reopened.db.prepare('UPDATE meta_approvals SET hash=? WHERE id=?').run('x',r.plan.id)).toThrow();expect(reopened.get(r.plan.id,'MBC').hash).toBe(r.hash);} finally {reopened.close();}
  } finally {if(!closed)f.store.close();rmSync(dir,{recursive:true,force:true});}
});

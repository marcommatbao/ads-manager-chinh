import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { execFileSync } from 'node:child_process';
const dirs:string[]=[];afterEach(()=>dirs.splice(0).forEach(dir=>fs.rmSync(dir,{recursive:true,force:true})));
const script=path.resolve('scripts/sanitize-standalone.mjs');
function fixture(){const root=fs.mkdtempSync(path.join(os.tmpdir(),'standalone-boundary-'));dirs.push(root);const build=path.join(root,'.next/standalone');fs.mkdirSync(build,{recursive:true});fs.writeFileSync(path.join(build,'server.js'),'// fixture');return {root,build};}
it('removes generated runtime data/env only, preserving original source and server',()=>{
 const {root,build}=fixture();for(const base of [root,build]){fs.mkdirSync(path.join(base,'data'));fs.writeFileSync(path.join(base,'data/value.json'),'TEST ONLY');fs.writeFileSync(path.join(base,'.env'),'TEST_ONLY=1');fs.writeFileSync(path.join(base,'.env.local'),'TEST_ONLY=2');}
 const out=execFileSync(process.execPath,[script],{cwd:root,encoding:'utf8'});expect(JSON.parse(out)).toEqual({removed:3,runtimeDataIncluded:false});expect(fs.existsSync(path.join(root,'data/value.json'))).toBe(true);expect(fs.existsSync(path.join(root,'.env'))).toBe(true);expect(fs.existsSync(path.join(build,'data'))).toBe(false);expect(fs.existsSync(path.join(build,'server.js'))).toBe(true);
});
it('fails before deleting any target when artifact data is a symlink',()=>{
 const {root,build}=fixture();const data=path.join(root,'data');fs.mkdirSync(data);fs.writeFileSync(path.join(data,'value'),'TEST');fs.symlinkSync(data,path.join(build,'data'));fs.writeFileSync(path.join(build,'.env'),'TEST_ONLY=1');expect(()=>execFileSync(process.execPath,[script],{cwd:root,stdio:'pipe'})).toThrow();expect(fs.existsSync(path.join(data,'value'))).toBe(true);expect(fs.existsSync(path.join(build,'.env'))).toBe(true);
});

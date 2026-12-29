// Build diagnostic tarballs from pinned sources without editing the checkout.
// Run from the package root with npm ci already complete and an empty output directory.
import {execFileSync as run} from "node:child_process";
import {readFileSync, writeFileSync, mkdirSync, cpSync, lstatSync} from "node:fs";
import {resolve, join} from "node:path";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const base="e2af976604aad0c6648c287dd6a3e13cefa1a4ce";
const target="68ee957cf7ad8be8f5a252b62f9f145ac256b193";
const file="src/scenes/crash-gpu.js";
const source=rev=>run("git",["show",rev+":"+file],{encoding:"utf8"});
const g=source(base),i=source(target);
function replace(s,a,b){
 assert.equal(s.split(a).length,2,a);
 return s.replace(a,()=>b);
}
function part(s,a,b){
 const start=s.indexOf(a),end=s.indexOf(b,start);
 assert(start>=0&&end>start,a);
 return s.slice(start,end);
}
function variant(id){
 let s=i;
 function swap(a,b,c=a){s=replace(s,part(i,a,b),part(g,c,b));}
 if(!id.includes("P")){
  swap("fn predict(","@compute @workgroup_size(64) fn damage","@compute @workgroup_size(64) fn integrate");
  swap("    const adjacent = new Uint32Array","    adjacent.set([coreSlots.length");
 }
 if(!id.includes("S")){
  swap("// One lane owns each bond","// Each manufactured panel","// Each group reads");
  s=replace(s,'dispatch(fit ? "projectRigCore" : "projectRig", true, 128);','dispatch(fit ? "projectRigCore" : "projectRig", true, this.n + (fit ? 128 : 64));');
 }
 if(!id.includes("C")){
  swap("fn buildBounds(","@compute @workgroup_size(64) fn finish");
  swap('      "seedIsland",','      "finish",','      "limbContact",');
  s=replace(s,"    const adjacent = new Uint32Array","    this.limbGroups = Math.ceil(this.n / 4) + receivers.length;\n    const adjacent = new Uint32Array");
  s=replace(s,'entry.endsWith("Island") ? 1','entry === "limbContact" ? this.limbGroups');
  swap("              // Damage and subdivision",'          dispatch("finish");');
 }
 if(id==="S-direct"){
  s=replace(s,part(s," for(var j=lane;j<u.edges;"," if(fit){")," for(var i=lane;i<u.n;i+=256u){if(src[i].tags.x!=2u){dst[i]=projectBody(i);}}\n");
 }
 if(id==="P-single")s=replace(s,"if(key>0u){","if(false){");
 if(id==="C-direct")s=replace(s,"let fast=u.capsules<=16u && count<=192u;","let fast=false;");
 return s;
}
const ids=["base","P","S","C","PS","PC","SC","PSC","S-direct","P-single","C-direct"];
assert.equal(variant("PSC"),i);
const shader=s=>s.split(String.fromCharCode(96))[1];
assert.equal(shader(variant("base")),shader(g));
assert.equal(new Set(ids.map(x=>shader(variant(x)))).size,ids.length);
if(!process.argv[2])process.exit(0);
const out=resolve(process.argv[2]),tree=join(out,"tree"),kit=join(out,"kit");
mkdirSync(tree,{recursive:true});
run("tar",["xf","-","-C",tree],{input:run("git",["archive",target],{maxBuffer:32000000})});
cpSync("node_modules",join(tree,"node_modules"),{recursive:true});
for(const dir of ["packs","api"])mkdirSync(join(kit,dir),{recursive:true});
const sha=data=>createHash("sha256").update(data).digest("hex");
const manifest={base,target,variants:{}};
for(const id of ids){
 const code=variant(id);
 writeFileSync(join(tree,file),code);
 run("npm",["run","build"],{cwd:tree});
 const pkg=JSON.parse(run("npm",["pack","--ignore-scripts","--json"],{cwd:tree}))[0];
 const archive=join(kit,"packs",id+".tgz");
 cpSync(join(tree,pkg.filename),archive);
 const consumer=join(out,"consumer-"+id);
 mkdirSync(consumer);
 writeFileSync(join(consumer,"package.json"),'{"private":true,"type":"module"}');
 run("npm",["install","--ignore-scripts","--no-fund","--no-audit",archive],{cwd:consumer});
 const installed=join(consumer,"node_modules/@plasius/gpu-physics");
 assert(!lstatSync(installed).isSymbolicLink());
 assert.equal(readFileSync(join(installed,file),"utf8"),code);
 writeFileSync(join(consumer,"api-entry.js"),"import * as api from '@plasius/gpu-physics/scenes'; window.api=api;\n");
 const bundle=join(kit,"api",id+".js");
 run(resolve("node_modules/.bin/esbuild"),["api-entry.js","--bundle","--platform=browser","--outfile="+bundle],{cwd:consumer});
 const row=manifest.variants[id]={shader:sha(shader(code)),source:sha(code),tarball:sha(readFileSync(archive)),bundle:sha(readFileSync(bundle))};
 writeFileSync(join(kit,"manifest.json"),JSON.stringify(manifest,null,2));
 console.log(id,row.bundle);
}

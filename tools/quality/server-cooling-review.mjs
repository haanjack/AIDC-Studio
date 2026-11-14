import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{engine:{type:'string'},liquid:{type:'string'},air:{type:'string'},output:{type:'string',default:'_workspace/server-cooling-review'}}});
assert.ok(values.engine&&values.liquid&&values.air,'Pass --engine, --liquid and --air handoff paths');
const output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-')),inputs={};
await mkdir(output,{recursive:true});
for(const cooling of ['liquid','air']){
  const handoff=resolve(values[cooling]),manifest=JSON.parse(await readFile(handoff,'utf8')),reference=manifest.review.referenceServer;
  assert.equal(reference.cooling,cooling);assert.equal(reference.gpusPerNode,8);assert.equal(reference.unit,'U');
  assert.equal(reference.units,cooling==='liquid'?4:10);assert.equal(reference.nodesPerRack,cooling==='liquid'?8:4);
  inputs[cooling]={handoff,sha256:manifest.scene.sha256,reference};
}
assert.ok(inputs.air.reference.nodeHeightM>inputs.liquid.reference.nodeHeightM*2);
for(const cooling of ['liquid','air']){
  const args=[resolve('tools/quality/godot-review.mjs'),'--engine',resolve(values.engine),'--handoff',inputs[cooling].handoff,'--matrix','--output',resolve(output,cooling)];
  console.log(`[server-cooling] ${cooling} actual GPU matrix`);
  const exit=await new Promise((done,reject)=>{const child=spawn(process.execPath,args,{windowsHide:true,stdio:'inherit'});child.on('error',reject);child.on('exit',done);});
  assert.equal(exit,0,`${cooling} native matrix failed`);
}
await writeFile(resolve(output,'server-cooling-review.json'),JSON.stringify({schema:'aidc.server-cooling-review/1',output,inputs,passed:true},null,2));
console.log(`[server-cooling] Both native variants passed: ${output}`);

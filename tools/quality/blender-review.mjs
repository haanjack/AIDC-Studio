import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{engine:{type:'string'},handoff:{type:'string'},samples:{type:'string',default:'24'},output:{type:'string',default:'_workspace/blender-review'}}});
assert.ok(values.engine&&values.handoff,'Pass --engine <Blender executable> --handoff <handoff.json|scene.glb>');
assert.ok(Number.isInteger(Number(values.samples))&&Number(values.samples)>=1&&Number(values.samples)<=4096);
const input=resolve(values.handoff),direct=input.toLowerCase().endsWith('.glb'),manifest=direct?null:JSON.parse(await readFile(input,'utf8'));
const sourcePath=direct?input:resolve(dirname(input),manifest.scene.file),source=await readFile(sourcePath),sha=createHash('sha256').update(source).digest('hex');
if(manifest)assert.equal(sha,manifest.scene.sha256);
const gltf=JSON.parse(source.subarray(20,20+source.readUInt32LE(12))),recipe=gltf.nodes.find(n=>n.extras?.aidcReview)?.extras.aidcReview,rig=gltf.nodes.find(n=>n.extras?.aidcLighting)?.extras.aidcLighting;
assert.ok(recipe,'Source must include its actual camera/output recipe');
const output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-'));await mkdir(output,{recursive:true});
let log='';
const exit=await new Promise((done,reject)=>{
  const args=['--background','--python-exit-code','1','--python',resolve('engines/blender/render_asset.py'),'--','--input',sourcePath,'--output',resolve(output,'cycles.png'),'--samples',values.samples,'--device','cpu'];
  const child=spawn(resolve(values.engine),args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
  const timer=setTimeout(()=>{child.kill();reject(new Error('Cycles review timed out'));},300_000);
  const collect=bytes=>{log+=bytes.toString();};child.stdout.on('data',collect);child.stderr.on('data',collect);
  child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',code=>{clearTimeout(timer);done(code);});
}).finally(()=>writeFile(resolve(output,'cycles.log'),log));
assert.equal(exit,0,log.slice(-5000));
const report=JSON.parse(await readFile(resolve(output,'cycles.render.json'),'utf8')),png=await readFile(resolve(output,'cycles.png'));
const close=(a,b)=>{assert.equal(a.length,b.length);a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-5,`${a} differs from ${b}`));};
const blender=v=>[v[0],-v[2],v[1]],unit=v=>v.map(x=>x/Math.hypot(...v)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
assert.equal(report.engine,'CYCLES');assert.equal(report.inputSha256,sha);assert.deepEqual(report.recipe,recipe);
assert.equal(createHash('sha256').update(await readFile(report.inputSnapshot)).digest('hex'),sha);
assert.equal(png.readUInt32BE(0),0x89504e47);assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[recipe.output.width,recipe.output.height]);
assert.equal(report.meshObjects,gltf.nodes.filter(n=>n.mesh!==undefined).length);
const camera=recipe.camera,forward=unit(blender(camera.target.map((v,i)=>v-camera.position[i]))),right=unit(cross(forward,blender(camera.up??[0,1,0]))),up=cross(right,forward);
close(report.resolvedCamera.position,blender(camera.position));close(report.resolvedCamera.forward,forward);close(report.resolvedCamera.up,up);
close([report.resolvedCamera.nearM,report.resolvedCamera.farM],[camera.nearM??.02,camera.farM??150]);
if(rig){
  assert.equal(report.lighting.source,'embedded-rig');assert.deepEqual(report.lighting.rig,rig);assert.equal(report.lighting.resolved.length,rig.lights.length);
  for(const [i,spec] of rig.lights.entries()){
    const actual=report.lighting.resolved[i],target=spec.target??[spec.position[0],spec.position[1]-1,spec.position[2]];
    close(actual.position,blender(spec.position));close(actual.forward,unit(blender(target.map((v,j)=>v-spec.position[j]))));
    const forward=unit(target.map((v,j)=>v-spec.position[j])),preferred=spec.up??(Math.abs(forward[1])>.99?[0,0,-1]:[0,1,0]),right=unit(cross(forward,preferred)),up=cross(right,forward);
    close(actual.right,blender(right));close(actual.up,blender(up));
    close([actual.powerW,actual.widthM,actual.depthM],[spec.cyclesPowerW,spec.widthM,spec.depthM]);
    const srgb=[1,3,5].map(j=>parseInt(spec.color.slice(j,j+2),16)/255);
    close(actual.colorLinear,srgb.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4));
  }
}else assert.equal(report.lighting.source,'legacy-review-fallback');
const evidence={output,sourceSha256:sha,verified:'actual-Cycles-camera-lights-import',visualEquivalence:'not-established',report};
await writeFile(resolve(output,'blender-review.json'),JSON.stringify(evidence,null,2));
console.log(JSON.stringify({output,sourceSha256:sha,width:report.width,height:report.height,meshObjects:report.meshObjects,triangles:report.triangles,lights:report.lighting.resolved.length,samples:report.samples,elapsedSeconds:report.elapsedSeconds,device:report.deviceBackend},null,2));

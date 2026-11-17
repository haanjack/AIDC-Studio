import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{engine:{type:'string'},handoff:{type:'string'},output:{type:'string',default:'_workspace/appearance-controls-review'}}});
assert.ok(values.engine&&values.handoff,'Pass --engine and --handoff=<scene.glb>');
const source=resolve(values.handoff),bytes=await readFile(source),sha=createHash('sha256').update(bytes).digest('hex');
const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12))),recipe=gltf.nodes.find(n=>n.extras?.aidcReview)?.extras.aidcReview;
assert.ok(recipe?.views?.['gpu-aisle'],'Use an actual current-project hall snapshot');
assert.ok(gltf.nodes.some(n=>n.extras?.aidcInfrastructure),'Missing planning details');
const output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-')),jobs=[];await mkdir(output,{recursive:true});
for(const backend of ['forward_plus','gl_compatibility']){
 const directory=resolve(output,backend);await mkdir(directory,{recursive:true});
 const args=['--path',resolve('engines/godot'),'--rendering-method',backend,'--rendering-driver',backend==='forward_plus'?'vulkan':'opengl3','--script','res://tests/fidelity_appearance_controls_test.gd','--',`--handoff=${source}`,'--quality=normal','--view=gpu-aisle',`--appearance-settings=${resolve(directory,'settings')}`,`--output=${directory}`];
 let log='';const child=spawn(resolve(values.engine),args,{windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});for(const stream of[child.stdout,child.stderr])stream.on('data',b=>log+=b.toString());
 const timer=setTimeout(()=>{if(process.platform==='win32')spawn('taskkill',['/pid',String(child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});else child.kill();},300000);
 const exit=await new Promise((done,reject)=>{child.once('error',reject);child.once('exit',done);}).finally(async()=>{clearTimeout(timer);await writeFile(resolve(directory,'runtime.log'),log);});
 assert.equal(exit,0,log.slice(-4500));assert.doesNotMatch(log,/(?:^|\n)(?:SCRIPT )?ERROR:/);
 const file=resolve(directory,'appearance-controls.json'),report=JSON.parse(await readFile(file));assert.ok(report.passed);assert.ok(Object.values(report.checks).every(Boolean));assert.equal(report.source_sha256,sha);assert.equal(report.renderer,backend);assert.equal(report.field_loaded,false);assert.equal(report.geometry.mesh_instances,gltf.nodes.filter(n=>n.mesh!==undefined).length);
 const pictures=[];for(const name of ['normal-default','normal-custom','infrastructure-controls','appearance-controls']){const path=resolve(directory,name+'.png'),png=await readFile(path);assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[recipe.output.width,recipe.output.height]);pictures.push({name,path,sha256:createHash('sha256').update(png).digest('hex')});}
 assert.notEqual(pictures[0].sha256,pictures[1].sha256);
 jobs.push({backend,path:file,checks:Object.keys(report.checks).length,geometry:report.geometry,pictures});console.log(JSON.stringify({backend,passed:true,checks:Object.keys(report.checks).length}));
}
await writeFile(resolve(output,'review.json'),JSON.stringify({passed:true,source,sourceSha256:sha,jobs,scope:'Actual current-project optional room controls and information picker on two renderers. No CFD solve or new FPS claim.'},null,2));console.log(JSON.stringify({passed:true,output}));

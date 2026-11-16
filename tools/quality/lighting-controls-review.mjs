import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{engine:{type:'string'},handoff:{type:'string'},field:{type:'string'},voxel:{type:'boolean',default:false},output:{type:'string',default:'_workspace/lighting-controls-review'}}});
assert.ok(values.engine&&values.handoff,'Pass --engine and --handoff');
const handoff=resolve(values.handoff),manifest=handoff.endsWith('.json')?JSON.parse(await readFile(handoff,'utf8')):null;
const bytes=await readFile(manifest?resolve(dirname(handoff),manifest.scene.file):handoff),sha=createHash('sha256').update(bytes).digest('hex');
const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12))),review=gltf.nodes.find(n=>n.extras?.aidcReview)?.extras.aidcReview;
assert.ok(review);if(manifest)assert.equal(manifest.scene.sha256,sha);
const output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-'));await mkdir(output,{recursive:true});
const reports=[];
for(const job of [{tag:'forward-auto',model:'auto'},{tag:'compatibility-area',model:'area',compatibility:true}]){
 const directory=resolve(output,job.tag);await mkdir(directory,{recursive:true});
 const args=['--path',resolve('engines/godot'),'--audio-driver','Dummy','--script','res://tests/fidelity_lighting_controls_test.gd'];
 if(job.compatibility)args.push('--rendering-driver','opengl3','--rendering-method','gl_compatibility');
 args.push('--',`--handoff=${handoff}`,'--quality=normal',`--light-model=${job.model}`,`--gi-cache=${resolve(directory,'cache')}`,`--output=${directory}`);
 if(values.voxel&&!job.compatibility)args.push('--review-voxel');
 if(values.field){const field=resolve(values.field);args.push(`--field=${field}`,`--field-sha=${createHash('sha256').update(await readFile(field)).digest('hex')}`);}
 console.log(`[lighting-controls] ${job.tag}`);let log='',timedOut=false;
 const exit=await new Promise((done,reject)=>{
  const child=spawn(resolve(values.engine),args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
  const timer=setTimeout(()=>{timedOut=true;if(process.platform==='win32')spawn('taskkill',['/pid',String(child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});else child.kill();},300000);
  const collect=b=>{log+=b.toString();};child.stdout.on('data',collect);child.stderr.on('data',collect);
  child.on('error',error=>{clearTimeout(timer);reject(error);});child.on('close',code=>{clearTimeout(timer);done(code);});
 }).finally(()=>writeFile(resolve(directory,'runtime.log'),log));
 assert.ok(!timedOut,`${job.tag} timed out`);assert.equal(exit,0,log.slice(-5000));assert.doesNotMatch(log,/(?:^|\n)(?:SCRIPT )?ERROR:/);
 const report=JSON.parse(await readFile(resolve(directory,'lighting-controls.json'),'utf8'));
 assert.equal(report.passed,true);assert.equal(report.source_sha256,sha);assert.ok(Object.keys(report.checks).length>=70);assert.ok(Object.values(report.checks).every(x=>x===true));
 assert.equal(report.renderer,job.compatibility?'gl_compatibility':'forward_plus');assert.equal(report.geometry.mesh_instances,gltf.nodes.filter(n=>n.mesh!==undefined).length);assert.equal(report.records.length,10);
 for(const record of report.records)if(record.image){const png=await readFile(resolve(directory,record.image));assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[review.output.width,review.output.height]);}
 if(values.field)assert.equal(report.field_hashes.length,6);
 if(reports.length)assert.deepEqual(report.field_hashes,reports[0].fieldHashes);
 reports.push({tag:job.tag,report:resolve(directory,'lighting-controls.json'),checks:Object.keys(report.checks).length,sourceSha256:sha,fieldHashes:report.field_hashes,voxelReviewed:report.voxel_reviewed});
 console.log(JSON.stringify(reports.at(-1)));
}
await writeFile(resolve(output,'lighting-controls-review.json'),JSON.stringify({passed:true,sourceSha256:sha,output,reports},null,2));
console.log(`[lighting-controls] Passed: ${output}`);

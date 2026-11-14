import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{engine:{type:'string'},handoff:{type:'string'},matrix:{type:'boolean',default:false},output:{type:'string',default:'_workspace/navigation-review'}}});
assert.ok(values.engine&&values.handoff,'Pass --engine and --handoff');
const input=resolve(values.handoff),manifest=input.toLowerCase().endsWith('.glb')?null:JSON.parse(await readFile(input,'utf8'));
const source=await readFile(manifest?resolve(dirname(input),manifest.scene.file):input),sha=createHash('sha256').update(source).digest('hex');
if(manifest)assert.equal(sha,manifest.scene.sha256);
const gltf=JSON.parse(source.subarray(20,20+source.readUInt32LE(12))),recipe=gltf.nodes.find(n=>n.extras?.aidcReview)?.extras.aidcReview;
const project=recipe.representation==='project-hall',count=gltf.nodes.filter(n=>n.extras?.aidcCollision).length;assert.ok(count>0,'Export equipment collision envelopes first');
const output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-'));await mkdir(output,{recursive:true});
const reports=[];
for(const [tag,quality,driver] of (values.matrix?[['normal','normal'],['high','high'],['compatibility','normal','opengl3']]:[['normal','normal']])){
  const directory=resolve(output,tag);await mkdir(directory,{recursive:true});
  const args=['--path',resolve('engines/godot'),'--audio-driver','Dummy','--script',`res://tests/fidelity_${project?'project_navigation':'navigation'}_test.gd`];
  if(driver)args.push('--rendering-driver',driver,'--rendering-method','gl_compatibility');
  args.push('--',`--handoff=${input}`,`--quality=${quality}`,`--output=${directory}`,`--expected-envelopes=${count}`);
  let log='';
  const exit=await new Promise((done,reject)=>{
    const child=spawn(resolve(values.engine),args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const timer=setTimeout(()=>{child.kill();reject(new Error('Navigation review timed out'));},120_000);
    const collect=bytes=>{log+=bytes.toString();};child.stdout.on('data',collect);child.stderr.on('data',collect);
    child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',code=>{clearTimeout(timer);done(code);});
  }).finally(()=>writeFile(resolve(directory,'navigation.log'),log));
  assert.equal(exit,0,log.slice(-6000));assert.ok(!/^SCRIPT ERROR:|^ERROR:/m.test(log),log);
  const report=JSON.parse(await readFile(resolve(directory,'navigation.json'),'utf8'));
  assert.equal(report.passed,true);assert.equal(report.source_sha256,sha);assert.equal(report.envelopes,count);
  for(const name of project?['walk-project.png','restored-project.png']:['walk-rack.png','restored-aisle.png','controls.png']){
    const png=await readFile(resolve(directory,name));assert.equal(png.readUInt32BE(0),0x89504e47);
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[recipe.output.width,recipe.output.height]);
  }
  reports.push({tag,report});console.log(JSON.stringify({tag,checks:report.checks.length,envelopes:report.envelopes,renderer:report.renderer,directory}));
}
await writeFile(resolve(output,'navigation-review.json'),JSON.stringify({output,sourceSha256:sha,project,reports},null,2));
console.log(`[navigation] Verified: ${output}`);

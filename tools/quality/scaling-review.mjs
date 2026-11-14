import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{engine:{type:'string'},handoff:{type:'string'},output:{type:'string',default:'_workspace/scaling-review'}}});
assert.ok(values.engine&&values.handoff,'Pass --engine and --handoff');
const engine=resolve(values.engine),handoff=resolve(values.handoff),output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-'));await mkdir(output,{recursive:true});
async function run(executable,args,logPath){
  let log='';
  const exit=await new Promise((done,reject)=>{
    const child=spawn(executable,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const timer=setTimeout(()=>{child.kill();reject(new Error('Scaling review timed out'));},240_000);
    const collect=bytes=>{log+=bytes.toString();};child.stdout.on('data',collect);child.stderr.on('data',collect);
    child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',code=>{clearTimeout(timer);done(code);});
  }).finally(()=>writeFile(logPath,log));
  assert.equal(exit,0,log.slice(-6000));assert.ok(!/^SCRIPT ERROR:|^ERROR:/m.test(log),log);return log;
}
const controls=[];
for(const driver of ['default','opengl3']){
  const directory=resolve(output,`controls-${driver}`);await mkdir(directory,{recursive:true});
  const args=['--path',resolve('engines/godot'),'--audio-driver','Dummy','--script','res://tests/fidelity_scaling_test.gd'];
  if(driver==='opengl3')args.push('--rendering-driver',driver,'--rendering-method','gl_compatibility');
  args.push('--',`--handoff=${handoff}`,`--quality=normal`,`--output=${directory}`);
  await run(engine,args,resolve(directory,'scaling.log'));
  const report=JSON.parse(await readFile(resolve(directory,'scaling.json'),'utf8'));assert.equal(report.passed,true);controls.push(report);
  console.log(`[scale] Actual shader/UI checks passed: ${driver}`);
}
const reports=[];
for(const quality of ['normal','high'])for(const scale of [.5,.75,1]){
  const directory=resolve(output,`${quality}-${scale}`);
  await run(process.execPath,[resolve('tools/quality/godot-review.mjs'),'--engine',engine,'--handoff',handoff,'--quality',quality,'--render-scale',String(scale),'--output',directory],resolve(output,`${quality}-${scale}.log`));
  const [child]=await readdir(directory),review=JSON.parse(await readFile(resolve(directory,child,'godot-review.json'),'utf8')),report=review.reports[0];
  assert.equal(report.resolution.render_scale,scale);assert.equal(report.source_sha256,controls[0].source_sha256);
  if(reports.length){assert.deepEqual(report.camera,reports[0].camera);assert.deepEqual(report.statistics,reports[0].statistics);assert.deepEqual([report.width,report.height],[reports[0].width,reports[0].height]);}
  reports.push(report);console.log(JSON.stringify({quality,scale,gpuMs:report.timing.gpu_mean_ms,image:report.output}));
}
await writeFile(resolve(output,'scaling-review.json'),JSON.stringify({output,controls,reports},null,2));
console.log(`[scale] Evidence: ${output}`);

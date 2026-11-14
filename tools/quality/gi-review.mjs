import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile,readdir,appendFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{engine:{type:'string'},handoff:{type:'string'},'light-gain':{type:'string',default:'2'},output:{type:'string',default:'_workspace/gi-review'}}});
assert.ok(values.engine&&values.handoff,'Pass --engine and --handoff');
const gain=Number(values['light-gain']);assert.ok(gain>=.25&&gain<=7.5);
const engine=resolve(values.engine),handoff=resolve(values.handoff),output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-')),cache=resolve(output,'cache');
await mkdir(output,{recursive:true});
async function run(executable,args){
  let log='';
  const exit=await new Promise((done,reject)=>{
    const child=spawn(executable,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const timer=setTimeout(()=>{child.kill();reject(new Error('GI review stage timed out'));},300_000);
    const collect=chunk=>{log+=chunk.toString();};child.stdout.on('data',collect);child.stderr.on('data',collect);
    child.on('error',error=>{clearTimeout(timer);reject(error);});child.on('exit',code=>{clearTimeout(timer);done(code);});
  });
  assert.equal(exit,0,log);assert.ok(!/^SCRIPT ERROR:|^ERROR:/m.test(log),log);return log;
}
const unit=await run(engine,['--path',resolve('engines/godot'),'--resolution','320x180','--audio-driver','Dummy','--script','res://tests/fidelity_gi_test.gd']);
await writeFile(resolve(output,'gi-unit.log'),unit);assert.match(unit,/"passed":true/);
const capabilities=JSON.parse(unit.split(/\r?\n/).find(line=>line.startsWith('{')));assert.equal(capabilities.runtime_voxel_bake,true);
const reports=[];
async function capture(name,gi,quality='high',driver,gainOverride=gain){
  console.log(`[GI] ${name}`);
  const directory=resolve(output,name),args=[resolve('tools/quality/godot-review.mjs'),'--engine',engine,'--handoff',handoff,'--quality',quality,'--gi',gi,'--gi-cache',cache,'--light-gain',String(gainOverride),'--output',directory];
  if(driver)args.push('--driver',driver);
  const log=await run(process.execPath,args);await writeFile(resolve(output,`${name}.log`),log);
  const children=await readdir(directory);assert.equal(children.length,1);
  const path=resolve(directory,children[0]),report=JSON.parse(await readFile(resolve(path,'godot-review.json'),'utf8')).reports[0];
  const result={name,report,image:`${name}/${children[0]}/${quality}.png`};reports.push(result);
  console.log(JSON.stringify({name,gi:report.features.gi_effective,cache:report.gi_cache.state,gpuMs:report.timing.gpu_mean_ms,luminance:report.image_luminance.mean}));
  return report;
}
await capture('normal','auto','normal');
await capture('ambient','ambient');
await capture('sdfgi','sdfgi');
const baked=await capture('voxel','voxel');assert.equal(baked.gi_cache.state,'baked');
const hit=await capture('voxel-cached','voxel');assert.equal(hit.gi_cache.state,'hit');assert.equal(hit.gi_cache.key,baked.gi_cache.key);
// Corrupt only the generated cache of this review. The next process must reject and rebuild it.
assert.ok(resolve(baked.gi_cache.resource).startsWith(`${cache}/`)||resolve(baked.gi_cache.resource).startsWith(`${cache}\\`));
await appendFile(baked.gi_cache.resource,Buffer.from('AIDC cache-integrity test'));
const recovered=await capture('voxel-recovered','voxel');assert.equal(recovered.gi_cache.state,'baked');assert.equal(recovered.gi_cache.reason,'invalid-or-corrupt');
const changed=await capture('voxel-light-change','voxel','high',undefined,gain+.25);assert.equal(changed.gi_cache.state,'baked');assert.notEqual(changed.gi_cache.key,baked.gi_cache.key);
const fallback=await capture('compatibility','voxel','high','opengl3');assert.equal(fallback.features.gi_effective,'ambient');assert.equal(fallback.features.fallback,true);assert.deepEqual(fallback.gi_cache,{});
for(const driver of ['default','opengl3']){
  const args=['--path',resolve('engines/godot'),'--resolution','640x360','--audio-driver','Dummy','--script','res://tests/fidelity_gi_switch_test.gd'];
  if(driver==='opengl3')args.push('--rendering-driver','opengl3','--rendering-method','gl_compatibility');
  args.push('--',`--handoff=${handoff}`,`--gi-cache=${cache}`,`--light-gain=${gain}`);
  const log=await run(engine,args);await writeFile(resolve(output,`gi-controls-${driver}.log`),log);assert.match(log,/"passed":true/);
}
for(const entry of reports){assert.equal(entry.report.source_sha256,baked.source_sha256);assert.deepEqual(entry.report.camera,baked.camera);assert.deepEqual([entry.report.width,entry.report.height],[baked.width,baked.height]);assert.deepEqual(entry.report.statistics.mesh_instances,baked.statistics.mesh_instances);}
const evaluation={runtimeVoxelBake:capabilities.runtime_voxel_bake,runtimeLightmapBake:capabilities.runtime_lightmap_bake,lightmapDecision:'Editor/UV2 preparation required; no LightmapGI bake was run and no LightmapGI bake quality/performance is claimed.',sourceSha256:baked.source_sha256,output,reports};
await writeFile(resolve(output,'gi-review.json'),JSON.stringify(evaluation,null,2));
const rows=reports.map(({name,report,image})=>`<tr><td><button data-image="${image}">${name}</button></td><td>${report.timing.gpu_mean_ms.toFixed(2)}</td><td>${report.timing.frame_p95_ms.toFixed(2)}</td><td>${report.gi_cache.state??'—'}</td></tr>`).join('');
await writeFile(resolve(output,'comparison.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><title>AIDC GI comparison</title><style>body{font:16px system-ui;background:#17202a;color:#e2e8ef;margin:24px}img{width:min(100%,1400px);height:auto}table{border-collapse:collapse}td,th{padding:8px;text-align:left}button{cursor:pointer}code{word-break:break-all}</style><h1>Same-scene GI comparison</h1><p>Source <code>${baked.source_sha256}</code> · ${baked.width}×${baked.height} · light gain ${gain}. Short stationary measurements; not a facility benchmark.</p><table><tr><th>View</th><th>GPU ms</th><th>Frame p95 ms</th><th>Voxel cache</th></tr>${rows}</table><p id="label">voxel</p><img id="render" src="${reports.find(r=>r.name==='voxel').image}" alt="Actual Godot render"><p>LightmapGI requires an editor/UV2 workflow. It was not baked or claimed as a supported runtime mode.</p><script>document.querySelectorAll('[data-image]').forEach(button=>button.onclick=()=>{document.getElementById('render').src=button.dataset.image;document.getElementById('label').textContent=button.textContent;});</script></html>`);
console.log(`[GI] Full comparison and cache recovery passed: ${output}`);

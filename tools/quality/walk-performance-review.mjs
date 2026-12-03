import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{engine:{type:'string'},handoff:{type:'string'},field:{type:'string'},'live-field':{type:'boolean',default:false},quality:{type:'string',default:'normal'},gi:{type:'string',default:'auto'},ssr:{type:'string',default:'auto'},ssil:{type:'string',default:'auto'},'review-aa':{type:'string',default:'current'},'render-scale':{type:'string',default:'1'},'batch-cell-m':{type:'string',default:'2'},'compare-cells':{type:'boolean',default:false},compatibility:{type:'boolean',default:false},matrix:{type:'boolean',default:false},quick:{type:'boolean',default:false},output:{type:'string',default:'_workspace/walk-performance'}}});
for (const effect of ['ssr','ssil']) assert.ok(['auto','on','off'].includes(values[effect]), `Invalid --${effect} mode`);
assert.ok(values.engine&&values.handoff,'Pass --engine and --handoff (a project GLB)');
assert.ok(['normal','high'].includes(values.quality));
assert.ok(['current','taa','fsr2','msaa4'].includes(values['review-aa']));
assert.ok(values['review-aa']==='current'||!values.compatibility&&!values.matrix,'Explicit AA comparison needs Forward+');
assert.ok([.5,.75,1,1.25].includes(Number(values['render-scale'])));
assert.ok([1,2,4,8,16].includes(Number(values['batch-cell-m'])));
assert.ok(!(values.matrix&&values['compare-cells']),'Run matrix and cell comparison separately');
assert.ok(!values['live-field']||values.field,'Live playback needs a matching --field');
const engine=resolve(values.engine),handoff=resolve(values.handoff),output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-'));
const bytes=await readFile(handoff),source=createHash('sha256').update(bytes).digest('hex');
assert.equal(bytes.toString('ascii',0,4),'glTF');
const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString('utf8'));
const review=gltf.nodes.find(n=>n.extras?.aidcReview)?.extras.aidcReview;
assert.equal(review?.representation,'project-hall');
await mkdir(output,{recursive:true});
const cell=Number(values['batch-cell-m']),scale=Number(values['render-scale']);
const jobs=values['compare-cells']?[{tag:'cell8-first',cell:8},{tag:'cell2',cell:2},{tag:'cell8-repeat',cell:8}].map(j=>({...j,quality:values.quality,scale,compatibility:values.compatibility})):
  values.matrix?[{tag:'normal',quality:'normal',scale:1},{tag:'high',quality:'high',scale:1},{tag:'high-75',quality:'high',scale:.75},{tag:'compatibility',quality:'high',scale:1,compatibility:true}].map(j=>({...j,cell})):
  [{tag:values.compatibility?'compatibility':values.quality,quality:values.quality,scale,cell,compatibility:values.compatibility}];
const reports=[];
function stopOwned(child){
  if(process.platform==='win32')spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
  else child.kill('SIGTERM');
}
for(const job of jobs){
  const directory=resolve(output,job.tag);await mkdir(directory,{recursive:true});
  const args=['--path',resolve('engines/godot'),'--audio-driver','Dummy','--script','res://tests/fidelity_walkthrough_performance.gd'];
  if(job.compatibility)args.push('--rendering-method','gl_compatibility','--rendering-driver','opengl3');
  args.push('--',`--handoff=${handoff}`,`--quality=${job.quality}`,`--render-scale=${job.scale}`,`--batch-cell-m=${job.cell}`,`--review-aa=${values['review-aa']}`,`--output=${directory}`);
  args.push(`--ssr=${values.ssr}`,`--ssil=${values.ssil}`,`--gi=${values.gi}`);
  if(values.field)args.push(`--field=${resolve(values.field)}`,'--flow-backend=auto');
  if(values['live-field'])args.push('--live-field');
  if(values.quick)args.push('--quick');
  console.log(`[walk] ${job.tag}: actual capsule paths, cell ${job.cell} m, scale ${job.scale}`);
  let log='',timedOut=false;
  const exit=await new Promise((done,reject)=>{
    const child=spawn(engine,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const timer=setTimeout(()=>{timedOut=true;stopOwned(child);},360000);
    const collect=chunk=>{log+=chunk.toString();};child.stdout.on('data',collect);child.stderr.on('data',collect);
    child.on('error',error=>{clearTimeout(timer);reject(error);});
    child.on('close',code=>{clearTimeout(timer);done(code);});
  }).finally(()=>writeFile(resolve(directory,'runtime.log'),log));
  assert.ok(!timedOut,`${job.tag} exceeded the owned-process timeout`);
  assert.equal(exit,0,log.slice(-6000));assert.ok(!/^SCRIPT ERROR:|^ERROR:/m.test(log),log.slice(-6000));
  const report=JSON.parse(await readFile(resolve(directory,'walk-performance.json'),'utf8'));
  assert.equal(report.passed,true);assert.equal(report.source_sha256,source);
  assert.equal(report.quality,job.quality);assert.equal(report.render_scale,job.scale);assert.equal(report.batching.spatial_cell_m,job.cell);
  assert.deepEqual(report.output_pixels,[review.output.width,review.output.height]);
  assert.equal(report.renderer,job.compatibility?'gl_compatibility':'forward_plus');
  assert.deepEqual(report.features.render_effect_modes, {ssr: values.ssr, ssil: values.ssil});
  assert.equal(report.records.length,2);assert.ok(report.records.every(r=>r.legs.length>=2&&r.legs.every(l=>l.arrived)&&r.wall_ms.samples>20));
  for(const record of report.records){
    assert.equal(record.snapshots.length,3);
    for(const snapshot of record.snapshots){
      const png=await readFile(resolve(directory,snapshot.image));assert.equal(png.readUInt32BE(0),0x89504e47);
      assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],report.output_pixels);
      assert.ok(Math.abs(snapshot.camera.position[1]-1.7)<1e-5);
    }
  }
  if(reports.length){
    const first=reports[0].report;
    for(const key of ['mesh_instances','triangles','materials','normal_mapped_materials','roughness_mapped_materials'])assert.equal(report.geometry[key],first.geometry[key],key);
    for(const [i,route] of report.records.entries()){
      assert.equal(route.id,first.records[i].id);assert.deepEqual(route.start,first.records[i].start);assert.deepEqual(route.end,first.records[i].end);
      assert.deepEqual(route.snapshots.map(s=>s.camera),first.records[i].snapshots.map(s=>s.camera),'Checkpoint poses changed');
    }
    assert.deepEqual(report.field_hashes,first.field_hashes,'Numerical inputs changed across cases');
  }
  reports.push({job,report});
  console.log(JSON.stringify({tag:job.tag,routes:report.records.map(r=>({id:r.id,meanMs:r.wall_ms.mean,p95Ms:r.wall_ms.p95,captures:r.captures_during_motion}))}));
}
const summary={passed:true,source_sha256:source,output,quick:values.quick,reviewAa:values['review-aa'],reports:reports.map(({job,report})=>({job,geometry:report.geometry,batching:report.batching,renderer:report.renderer,adapter:report.adapter,output_pixels:report.output_pixels,routes:report.records.map(({trace,...rest})=>rest)}))};
await writeFile(resolve(output,'review.json'),JSON.stringify(summary,null,2));
const rows=summary.reports.flatMap(({job,routes})=>routes.map(r=>`<tr><td>${job.tag}</td><td>${r.id}</td><td>${r.wall_ms.mean.toFixed(2)}</td><td>${r.wall_ms.p95.toFixed(2)}</td><td>${r.wall_ms.p99.toFixed(2)}</td><td>${r.wall_ms.max.toFixed(2)}</td><td>${r.wall_ms.over_50ms}/${r.wall_ms.samples}</td><td>${r.captures_during_motion}</td><td><a href="${job.tag}/${r.snapshots[1].image}">render</a></td></tr>`)).join('');
await writeFile(resolve(output,'review.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><title>AIDC native walking review</title><style>body{font:16px system-ui;color:#e5edf5;background:#15212d;margin:24px}table{border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #45576a;text-align:left}a{color:#80ccff}code{word-break:break-all}</style><h1>Actual native walking paths</h1><p>Source <code>${source}</code>. Same equipment, base geometry and metric camera checkpoints. Eye height 1.7 m.</p><table><tr><th>Case</th><th>Route</th><th>Mean ms</th><th>p95 ms</th><th>p99 ms</th><th>Max ms</th><th>&gt;50 ms / frames</th><th>Moving captures</th><th>Checkpoint</th></tr>${rows}</table><p>Production capsule physics with test-injected held keys. Moving reflection preparation is included. PNG readback/encoding occurs after each measured route. Wall intervals include trace overhead; viewport GPU timing is separate. Checkpoint PNGs are untimed pose replays, not video frames. This representative hall does not prove arbitrary facility scale or 60 FPS. See per-case raw traces/logs and review.json.</p></html>`);
console.log(JSON.stringify({passed:true,output}));

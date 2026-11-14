import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { _electron as electron } from 'playwright';
import { analyzeProject, createReferenceProject, findCatalogItem, inspectSceneGlb, rackCableGroups } from '../../packages/core/src/index.ts';

const {values}=parseArgs({options:{executable:{type:'string'},engine:{type:'string'},output:{type:'string',default:'_workspace/viewpoint-review'},reflections:{type:'boolean',default:false}}});
assert.ok(values.executable && values.engine,'Pass --executable for Electron and --engine for Godot');
const output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-')),data=resolve(output,'data/projects');
await mkdir(data,{recursive:true});
const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project;
project.id='viewpoint-review'; project.name='Six GPU racks — native inspection';
// An isolated review room, not a new default or a claim about a particular building.
Object.assign(project.halls[0],{clearHeight:3.6,ceilingPlenumHeight:.4,verticals:{topClearanceM:.2}});
await writeFile(resolve(data,`${project.id}.json`),JSON.stringify(project));
const gpuIds=project.equipment.filter(e=>e.hallId===project.halls[0].id && findCatalogItem(e.catalogId)?.category==='gpu-rack').map(e=>e.id);
assert.equal(gpuIds.length,6);
const env={...process.env,AIDC_DESKTOP_USER_DATA:resolve(output,'user-data'),AIDC_DATA_DIR:data,AIDC_SEED:'0',AIDC_GODOT_BIN:resolve(values.engine)};delete env.ELECTRON_RUN_AS_NODE;
let desktop,page,source,sourceTransfer;const errors=[];
async function run(name,args){
  console.log('[viewpoints] '+name);
  const child=spawn(resolve(values.engine),['--path',resolve('engines/godot'),...args],{windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});
  let log='';for(const stream of [child.stdout,child.stderr])stream.on('data',bytes=>{log+=bytes.toString();});
  const timer=setTimeout(()=>child.kill(),180000);
  const code=await new Promise((done,reject)=>{child.once('error',reject);child.once('exit',done);}).finally(async()=>{clearTimeout(timer);await writeFile(resolve(output,name+'.log'),log);});
  assert.equal(code,0,log.slice(-3500));assert.doesNotMatch(log,/(?:^|\n)(?:SCRIPT )?ERROR:/);
}
try{
  desktop=await electron.launch({executablePath:resolve(values.executable),args:[resolve('tools/release/desktop-main.cjs')],cwd:resolve('.'),env,timeout:60000});
  page=await desktop.firstWindow({timeout:60000});await page.waitForURL('http://127.0.0.1:*/**');const address=new URL(page.url()).origin;
  await page.evaluate(()=>localStorage.setItem('aidc:uiLocale','en'));await page.reload();
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/api/native-view/uploads')){sourceTransfer=request.postDataJSON();console.log('[viewpoints] Scene transfer bytes: '+sourceTransfer.byteLength);}});
  await page.locator(`[data-home-recent="${project.id}"]`).click({timeout:45000});await page.locator('[data-open-analysis]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-native-open]')?.disabled);
  await page.locator('[data-native-open]').click({timeout:90000});
  console.log('[viewpoints] Actual desktop app preparing the six-rack scene');
  await page.waitForFunction(()=>document.querySelector('[data-native-error]') || ['ready','error'].includes(document.querySelector('[data-native-view]')?.getAttribute('data-native-phase')),null,{timeout:180000});
  const error=await page.locator('[data-native-error]').count()?await page.locator('[data-native-error]').textContent():'';
  assert.equal(await page.locator('[data-native-view]').getAttribute('data-native-phase'),'ready',error);
  const info=await page.request.get(`${address}/api/native-view`).then(r=>r.json());assert.equal(info.active.length,1);
  const session=info.active[0],dir=resolve(data,'.native-view',session.id),native=JSON.parse(await readFile(resolve(dir,'state.json'),'utf8'));
  source=resolve(dir,'scene.glb');const bytes=await readFile(source),scene=inspectSceneGlb(bytes),metadata=scene.gltf.nodes.find(n=>n.extras?.aidcNativeView).extras.aidcNativeView;
  assert.equal(metadata.selection,'service-row');assert.ok(gpuIds.includes(metadata.focusId));
  const coolant=scene.gltf.nodes.filter(n=>n.extras?.aidcCoolantExterior?.component==='hose');
  const dressed=new Set(),hoseInstances=[];
  for(const group of coolant){
    const spec=group.extras.aidcCoolantExterior;
    assert.equal(spec.representation,'generic-unrated-exterior');
    assert.equal(spec.layout.manifolds.length,2);assert.equal(spec.layout.hoses.length,10);
    assert.ok(spec.layout.manifolds.every(m=>m.upstream==='unbound'));
    for(const index of group.children){
      const node=scene.gltf.nodes[index];assert.ok(gpuIds.includes(node.extras.equipmentId));
      assert.ok(!dressed.has(node.extras.equipmentId));dressed.add(node.extras.equipmentId);
      assert.ok(node.mesh!==undefined);hoseInstances.push({equipmentId:node.extras.equipmentId,count:spec.layout.hoses.length});
    }
  }
  assert.deepEqual([...dressed].sort(),[...gpuIds].sort());
  const cables=scene.gltf.nodes.filter(n=>n.extras?.aidcCableGeometry);
  const expectedLeads=new Map();
  for(const group of rackCableGroups(project,analyzeProject(project),project.halls[0].id,{detail:true,limit:65536}).groups){
    const set=expectedLeads.get(group.rackId)??new Set();
    set.add(JSON.stringify([group.socketPoint,group.points[0],group.fabricKey]));expectedLeads.set(group.rackId,set);
  }
  const actualLeads=new Map();
  for(const node of cables){
    const spec=node.extras.aidcCableGeometry;
    assert.equal(spec.schema,'aidc.patch-cable-geometry/1');assert.equal(spec.representation,'per-port-leads-and-representative-manager-bundles');
    assert.equal(spec.role,node.extras.aidcCableRole);assert.ok(spec.leadCount>0);assert.equal(spec.packingFactor,.72);
    assert.ok(node.mesh!==undefined);assert.ok(scene.gltf.meshes[node.mesh].primitives.every(p=>(p.mode??4)===4&&p.attributes.NORMAL!==undefined));
    for(const primitive of scene.gltf.meshes[node.mesh].primitives)assert.ok((scene.gltf.materials[primitive.material].emissiveFactor??[0,0,0]).every(v=>v===0),'Physical cable jacket emits light');
    actualLeads.set(spec.rackId,(actualLeads.get(spec.rackId)??0)+spec.leadCount);
  }
  assert.deepEqual([...actualLeads.keys()].sort(),[...expectedLeads.keys()].sort());
  for(const [id,keys] of expectedLeads)assert.equal(actualLeads.get(id),keys.size,`${id}: missing/duplicated physical port leads`);
  for(const key of ['project','gpu-aisle','service-row','rack-front','rack-rear'])assert.ok(scene.review.views[key],key);
  assert.equal(native.rendered,true);assert.equal(native.renderer,'forward_plus');
  assert.equal(scene.reflections.hallId,project.halls[0].id);
  assert.ok(scene.reflections.volumes.some(v=>v.kind==='aisle'));assert.ok(scene.reflections.volumes.some(v=>v.kind==='service'));
  assert.equal(native.reflections.candidates,scene.reflections.volumes.length);assert.equal(native.reflections.pending,0);
  assert.equal(native.reflections.effective,'local');assert.ok(native.reflections.active<=native.reflections.budget);
  assert.equal(native.statistics.mesh_instances,scene.gltf.nodes.filter(n=>n.mesh!==undefined).length);
  await writeFile(resolve(output,'desktop.png'),await page.screenshot());await writeFile(resolve(output,'native-start.png'),await readFile(resolve(dir,'initial.png')));
  await desktop.close();desktop=undefined;
  assert.equal(JSON.parse(await readFile(resolve(dir,'state.json'),'utf8')).phase,'closed');
  assert.deepEqual(errors,[]);
  if(values.reflections){
    await run('reflection-controls',['--script','res://tests/fidelity_reflections_controls_test.gd','--',`--handoff=${source}`,`--output=${resolve(output,'reflections')}`]);
    assert.equal(JSON.parse(await readFile(resolve(output,'reflections/reflection-controls.json'),'utf8')).passed,true);
  }
  await run('viewpoint-controls',['--script','res://tests/fidelity_viewpoints_test.gd','--',`--handoff=${source}`,`--output=${resolve(output,'controls')}`,'--quality=normal']);
  const controls=JSON.parse(await readFile(resolve(output,'controls/viewpoints.json'),'utf8'));assert.equal(controls.passed,true);
  const captures=[];
  for(const [name,view,quality,compatibility] of [
    ['aisle-normal','gpu-aisle','normal',false],['aisle-high','gpu-aisle','high',false],
    ['service-normal','service-row','normal',false],['service-high','service-row','high',false],
    ['front-high','rack-front','high',false],['rear-high','rack-rear','high',false],
    ['aisle-compatibility','gpu-aisle','normal',true],
  ]){
    await run(name,[...(compatibility?['--rendering-method','gl_compatibility']:[]),'--scene','res://fidelity.tscn','--',`--handoff=${source}`,`--view=${view}`,`--quality=${quality}`,`--capture=${resolve(output,name+'.png')}`]);
    const report=JSON.parse(await readFile(resolve(output,name+'.render.json'),'utf8'));
    assert.equal(report.source_sha256,session.sourceSha256);assert.equal(report.viewpoint,view);
    assert.equal(report.statistics.mesh_instances,native.statistics.mesh_instances);
    assert.equal(report.camera.vertical_fov_deg,scene.review.views[view].verticalFovDeg);
    scene.review.views[view].position.forEach((n,i)=>assert.ok(Math.abs(n-report.camera.position[i])<1e-5));
    captures.push(report);
  }
  const report={passed:true,output,source,sourceTransfer,session,native,metadata,controls,captures,gpuIds,hoseInstances,physicalPatchLeads:Object.fromEntries(actualLeads),errors};
  await writeFile(resolve(output,'viewpoint-review.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:true,output,source,instances:native.statistics.mesh_instances,metadata}));
}catch(error){await page?.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});await writeFile(resolve(output,'failure.json'),JSON.stringify({error:String(error),errors,source,sourceTransfer},null,2));throw error;}
finally{await desktop?.close();}

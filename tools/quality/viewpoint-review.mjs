import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { _electron as electron } from 'playwright';
import * as THREE from 'three';
import { analyzeProject, cableViewRows, createReferenceProject, findCatalogItem, inspectSceneGlb, rackCableGroups } from '../../packages/core/src/index.ts';
import { physicalJacketKey, RACK_CABLE_GEOMETRY_MODEL } from '../../apps/web/src/viewer/physicalRackJackets.ts';
import {networkServiceBand} from '../../apps/web/src/viewer/rackNetworkProfile.ts';

const {values}=parseArgs({options:{executable:{type:'string'},engine:{type:'string'},output:{type:'string',default:'_workspace/viewpoint-review'},'fixed-preview':{type:'boolean',default:false},reflections:{type:'boolean',default:false},fixtures:{type:'boolean',default:false}}});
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
function auditFixtures(scene,bytes){
  const g=scene.gltf,worlds=new Map(),identity=new THREE.Matrix4();
  const walk=(index,parent)=>{
    const n=g.nodes[index],local=n.matrix?new THREE.Matrix4().fromArray(n.matrix):new THREE.Matrix4().compose(new THREE.Vector3().fromArray(n.translation??[0,0,0]),new THREE.Quaternion().fromArray(n.rotation??[0,0,0,1]),new THREE.Vector3().fromArray(n.scale??[1,1,1]));
    const world=parent.clone().multiply(local);worlds.set(index,world);for(const child of n.children??[])walk(child,world);
  };
  for(const index of g.scenes[g.scene??0].nodes)walk(index,identity);
  const fixtures=new Map(),binaryStart=28+bytes.readUInt32LE(12);
  for(const batch of g.nodes.filter(n=>n.extras?.aidcLuminaire)){
    const spec=batch.extras.aidcLuminaire;assert.equal(spec.schema,'aidc.luminaire/1');assert.equal(spec.representation,'generic-unrated-linear-led');
    for(const index of batch.children??[]){
      const n=g.nodes[index],id=n.extras?.aidcFixtureSourceId;if(!id||n.mesh===undefined)continue;
      const item=fixtures.get(id)??{id,nominal:spec.nominal,components:[],bounds:new THREE.Box3()};item.components.push(spec.component);
      for(const primitive of g.meshes[n.mesh].primitives){
        const position=g.accessors[primitive.attributes.POSITION];assert.ok(position.min&&position.max);
        item.bounds.union(new THREE.Box3(new THREE.Vector3().fromArray(position.min),new THREE.Vector3().fromArray(position.max)).applyMatrix4(worlds.get(index)));
        const material=g.materials[primitive.material];
        if(spec.component==='diffuser'){
          assert.equal(spec.emittingFace,'down');assert.equal(spec.prismPitchM,.004);assert.equal(material.extensions.KHR_materials_emissive_strength.emissiveStrength,3.2);
          assert.ok(material.emissiveTexture&&material.normalTexture&&material.pbrMetallicRoughness.metallicRoughnessTexture);
          const normal=g.accessors[primitive.attributes.NORMAL],view=g.bufferViews[normal.bufferView],offset=binaryStart+(view.byteOffset??0)+(normal.byteOffset??0);
          assert.equal(normal.componentType,5126);const direction=new THREE.Vector3(bytes.readFloatLE(offset),bytes.readFloatLE(offset+4),bytes.readFloatLE(offset+8)).transformDirection(worlds.get(index));
          assert.ok(direction.dot(new THREE.Vector3(0,-1,0))>.99999,'Diffuser emits upward or sideways');
        }else assert.ok((material.emissiveFactor??[0,0,0]).every(n=>n===0),'Metal/plastic housing emits light');
      }
      fixtures.set(id,item);
    }
  }
  const lighting=g.nodes.find(n=>n.extras?.aidcLighting).extras.aidcLighting;assert.equal(fixtures.size,lighting.fixtureCount);
  for(const fixture of fixtures.values())assert.deepEqual(fixture.components.sort(),['diffuser','endcaps','fasteners','housing']);
  for(const light of lighting.lights){
    const item=fixtures.get(light.sourceId);assert.ok(item,'Physical source ID is missing');
    const center=item.bounds.getCenter(new THREE.Vector3()),size=item.bounds.getSize(new THREE.Vector3());
    assert.ok(center.distanceTo(new THREE.Vector3(light.position[0],light.position[1]+.04,light.position[2]))<2e-5,'Fixture center moved away from its source');
    const expected=light.up[0]?[.08,.05,light.widthM]:[light.widthM,.05,.08];expected.forEach((v,i)=>assert.ok(Math.abs(size.getComponent(i)-v)<2e-5,'Fixture dimensions changed'));
  }
  return [...fixtures.values()].map(({bounds,...item})=>({...item,min:bounds.min.toArray(),max:bounds.max.toArray()}));
}
try{
  desktop=await electron.launch({executablePath:resolve(values.executable),args:[resolve('tools/release/desktop-main.cjs')],cwd:resolve('.'),env,timeout:60000});
  page=await desktop.firstWindow({timeout:60000});await page.waitForURL('http://127.0.0.1:*/**');const address=new URL(page.url()).origin;
  await page.evaluate(fixed=>{localStorage.setItem('aidc:uiLocale','en');if(fixed)localStorage.setItem('aidc:graphics:v1',JSON.stringify({preset:'balanced',resolution:1,adaptive:false,detailed:false,ao:true,shadows:2048}));},values['fixed-preview']);await page.reload();
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/api/native-view/uploads')){sourceTransfer=request.postDataJSON();console.log('[viewpoints] Scene transfer bytes: '+sourceTransfer.byteLength);}});
  await page.locator(`[data-home-recent="${project.id}"]`).click({timeout:45000});
  await page.locator('[data-home-open]').click();await page.locator('[data-open-analysis]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-native-open]')?.disabled);
  await page.locator('[data-native-open]').click({timeout:90000});
  console.log('[viewpoints] Actual desktop app preparing the six-rack scene');
  await page.waitForFunction(()=>document.querySelector('[data-native-error]') || ['ready','error'].includes(document.querySelector('[data-native-view]')?.getAttribute('data-native-phase')),null,{timeout:180000});
  const error=await page.locator('[data-native-error]').count()?await page.locator('[data-native-error]').textContent():'';
  assert.equal(await page.locator('[data-native-view]').getAttribute('data-native-phase'),'ready',error);
  const info=await page.request.get(`${address}/api/native-view`).then(r=>r.json());assert.equal(info.active.length,1);
  const session=info.active[0],dir=resolve(data,'.native-view',session.id),native=JSON.parse(await readFile(resolve(dir,'state.json'),'utf8'));
  source=resolve(dir,'scene.glb');const bytes=await readFile(source),scene=inspectSceneGlb(bytes),metadata=scene.gltf.nodes.find(n=>n.extras?.aidcNativeView).extras.aidcNativeView;
  const fixtureAudit=auditFixtures(scene,bytes);assert.equal(native.display.effective,'agx');assert.equal(native.display.exposure_ev,0);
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
  const computeIds=project.equipment.filter(e=>['cpu-rack','storage-rack'].includes(findCatalogItem(e.catalogId)?.category)).map(e=>e.id);
  const analysis=analyzeProject(project),sourceGroups=rackCableGroups(project,analysis,project.halls[0].id,{detail:true,limit:65536}).groups,expectedLeads=new Map();
  for(const group of sourceGroups){
    const set=expectedLeads.get(group.rackId)??new Set();
    set.add(JSON.stringify([group.socketPoint,group.points[0],group.fabricKey]));expectedLeads.set(group.rackId,set);
  }
  const actualLeads=new Map();
  for(const node of cables){
    const spec=node.extras.aidcCableGeometry;
    const network=spec.networkRouteCount>0,band=network?networkServiceBand(findCatalogItem(project.equipment.find(r=>r.id===spec.rackId).catalogId)):undefined;
    assert.equal(spec.schema,'aidc.patch-cable-geometry/3');assert.equal(spec.representation,'per-cage-leads;joined-local-cords;cabinet-collectors');
    assert.equal(spec.diameterBasis,'termination-jacket-radius');assert.equal(spec.upstreamRepresentation,'representative-tray-trunks;breakout-map-unverified');
    assert.equal(spec.role,node.extras.aidcCableRole);assert.ok(spec.leadCount>0);assert.ok(spec.jacketCount>0);
    assert.equal(spec.managerPacking,network?'source-row-grid':computeIds.includes(spec.rackId)?'bounded-shelves;one-or-two-columns':'metric-shelves+isotonic-service-heights');assert.equal(spec.anchorPacking,'metric-face-bays+source-bands');assert.equal(spec.managerOverflows,0);
    assert.equal(spec.geometryModel,RACK_CABLE_GEOMETRY_MODEL);assert.equal(spec.serviceOverflows,0);assert.equal(spec.managerWidthM,network?band.widthM:.0145);assert.equal(spec.networkRouteFailures,0);
    assert.equal(spec.serviceArcCount,gpuIds.includes(spec.rackId)?spec.jacketCount:0);assert.equal(spec.serviceFan,network?'elliptic-source-grid':gpuIds.includes(spec.rackId)?'row-preserving-cubic':computeIds.includes(spec.rackId)?'capsule-reserved-fillets':'filleted-polyline+joined-local-cords');
    assert.equal(spec.plannedFanCount,computeIds.includes(spec.rackId)?spec.jacketCount:0);assert.equal(spec.fanReservationFailures,0);assert.ok(network?Number.isInteger(spec.networkRouteCount)&&spec.networkRouteCount<=spec.jacketCount&&spec.maximumServiceColumns>=1&&spec.maximumServiceColumns<=spec.networkRouteCount:computeIds.includes(spec.rackId)?spec.maximumServiceColumns>=1&&spec.maximumServiceColumns<=2:spec.maximumServiceColumns===0);
    assert.equal(spec.cordCount+spec.localCordCount,spec.jacketCount);assert.ok(Number.isInteger(spec.unresolvedLocalConnectionCount)&&spec.unresolvedLocalConnectionCount>=0);
    assert.equal(spec.localRouteFailures,0);assert.ok(Number.isInteger(spec.reservedLocalCordCount)&&spec.reservedLocalCordCount>=0&&spec.reservedLocalCordCount<=spec.localCordCount);
    assert.equal(spec.unresolvedLocalCollectorCount,spec.unresolvedLocalCollectors.length);assert.ok(spec.unresolvedLocalCollectors.every(c=>c.reason==='shared-cage-breakout'&&c.handoff==='unbound-representative-route'&&c.connectionKeys.length>0));
    assert.equal(spec.roofOverflows,0);assert.equal(spec.roofRouting,network?'concentric-side-grid':'capsule-reserved-bends+service-face-collectors');assert.equal(spec.collectorHandoff,'unbound-representative-route');assert.ok(Number.isInteger(spec.roofPlannedCount)&&spec.roofPlannedCount>=0&&spec.roofPlannedCount<=spec.jacketCount);
    assert.ok(node.mesh!==undefined);assert.ok(scene.gltf.meshes[node.mesh].primitives.every(p=>(p.mode??4)===4&&p.attributes.NORMAL!==undefined));
    for(const primitive of scene.gltf.meshes[node.mesh].primitives)assert.ok((scene.gltf.materials[primitive.material].emissiveFactor??[0,0,0]).every(v=>v===0),'Physical cable jacket emits light');
    actualLeads.set(spec.rackId,(actualLeads.get(spec.rackId)??0)+spec.leadCount);
  }
  assert.deepEqual([...actualLeads.keys()].sort(),[...expectedLeads.keys()].sort());
  for(const [id,keys] of expectedLeads)assert.equal(actualLeads.get(id),keys.size,`${id}: missing/duplicated physical port leads`);
  // Connectivity expectations come from schedule edges and physical cage ownership,
  // rather than totals tied to this fixture's current server/switch population.
  const endpointAddress=(id,port)=>JSON.stringify([id,port]),byAddress=new Map(sourceGroups.map(g=>[endpointAddress(g.rackId,g.port),g])),uses=new Map();
  const rows=cableViewRows(project,analysis).filter(r=>r.state==='active');
  for(const row of rows)for(const end of [row.fromEndpoint,row.toEndpoint]){const group=byAddress.get(endpointAddress(end.equipmentId,end.port));if(group){const key=physicalJacketKey(group),set=uses.get(key)??new Set();set.add(row.connectionKey);uses.set(key,set);}}
  const local=rows.filter(r=>r.fromEndpoint.equipmentId===r.toEndpoint.equipmentId),pairs=local.map(row=>[row.fromEndpoint,row.toEndpoint].map(e=>byAddress.get(endpointAddress(e.equipmentId,e.port))));
  assert.ok(pairs.every(ends=>ends.every(Boolean)),'Unlocated same-rack endpoint');
  const simple=pairs.filter(ends=>{const keys=ends.map(physicalJacketKey);return keys[0]!==keys[1]&&keys.every(k=>uses.get(k).size===1);});
  const computeCages=new Set(sourceGroups.filter(g=>computeIds.includes(g.rackId)&&g.routing!=='local').map(physicalJacketKey));
  assert.equal(cables.reduce((sum,n)=>sum+n.extras.aidcCableGeometry.localCordCount,0),simple.length);
  assert.equal(cables.reduce((sum,n)=>sum+n.extras.aidcCableGeometry.plannedFanCount,0),computeCages.size);
  assert.equal(cables.reduce((sum,n)=>sum+n.extras.aidcCableGeometry.unresolvedLocalConnectionCount,0),local.length-simple.length);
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
  if(values.fixtures)await run('fixture-controls',['--script','res://tests/fidelity_luminaire_test.gd','--',`--handoff=${source}`,`--output=${resolve(output,'fixtures')}`]);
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
  const report={passed:true,output,source,sourceTransfer,fixedPreview:values['fixed-preview'],session,native,metadata,controls,captures,gpuIds,hoseInstances,physicalPatchLeads:Object.fromEntries(actualLeads),fixtureAudit,errors};
  await writeFile(resolve(output,'viewpoint-review.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:true,output,source,instances:native.statistics.mesh_instances,metadata}));
}catch(error){await page?.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});await writeFile(resolve(output,'failure.json'),JSON.stringify({error:String(error),errors,source,sourceTransfer},null,2));throw error;}
finally{await desktop?.close();}

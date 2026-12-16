import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import * as THREE from 'three';
import {analyzeProject,rackCableGroups,inspectSceneGlb,resolveCatalog,rackSlotMap,rackDeviceLayout} from '../../packages/core/src/index.ts';
import {CABLE_PLANNER_SOURCES} from './cable-clearance.ts';
import {physicalRackJackets,physicalJacketKey,RACK_CABLE_GEOMETRY_MODEL} from '../../apps/web/src/viewer/physicalRackJackets.ts';
import {physicalRackCords} from '../../apps/web/src/viewer/cableGeometry.ts';

const {values}=parseArgs({options:{project:{type:'string'},scene:{type:'string'},engine:{type:'string'},output:{type:'string',default:'_workspace/cable-inspection-review'},profiles:{type:'string',default:'normal,high,compatibility'},'mesh-lod':{type:'string',default:'adaptive'},'clearance-report':{type:'string'}}});
assert.ok(values.project&&values.scene&&values.engine,'Pass --project, --scene (original GLB) and --engine');
const profiles=values.profiles.split(',');assert.ok(profiles.length&&new Set(profiles).size===profiles.length&&profiles.every(p=>['normal','high','compatibility'].includes(p)));
assert.ok(['adaptive','full'].includes(values['mesh-lod']));
const projectPath=resolve(values.project),scenePath=resolve(values.scene),engine=resolve(values.engine),output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const projectBytes=await readFile(projectPath),sceneBytes=await readFile(scenePath),project=JSON.parse(projectBytes),source=inspectSceneGlb(sceneBytes),sourceSha256=hash(sceneBytes);
const native=source.gltf.nodes.find(n=>n.extras?.aidcNativeView)?.extras.aidcNativeView;
assert.ok(native?.focusId&&source.review.views['rack-front'],'A focused detailed project scene is required');
const rack=project.equipment.find(e=>e.id===native.focusId);assert.ok(rack,'Focused rack is absent from the supplied project');
const physicalCableRecords=source.gltf.nodes.filter(n=>n.extras?.aidcCableGeometry).map(n=>n.extras.aidcCableGeometry);
const analysis=analyzeProject(project),groups=rackCableGroups(project,analysis,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536});
assert.equal(groups.omitted,0);
if(physicalCableRecords.length&&physicalCableRecords.every(s=>['aidc.patch-cable-geometry/2','aidc.patch-cable-geometry/3'].includes(s.schema))){
 const all=rackCableGroups(project,analysis,rack.hallId,{detail:true,limit:65536});assert.equal(all.omitted,0);
 const sockets=new Set(all.groups.map(g=>JSON.stringify([g.rackId,g.socketPoint,g.termination.form])));
 assert.equal(physicalCableRecords.reduce((sum,s)=>sum+s.jacketCount,0),sockets.size);
 assert.equal(physicalCableRecords.reduce((sum,s)=>sum+s.managerOverflows,0),0);
 assert.equal(physicalCableRecords.reduce((sum,s)=>sum+s.roofOverflows,0),0);
 if(physicalCableRecords.every(s=>['separate-service-passages/1','reserved-roof-bends/1','isolated-gpu-service-shelves/1','joined-local-service-cords/1','reserved-compute-service-cords/1','compact-host-service-cords/1','managed-switch-service-cords/1','elliptic-network-service-cords/1','reserved-network-local-cords/1','unbound-local-collectors/1',RACK_CABLE_GEOMETRY_MODEL].includes(s.geometryModel)))assert.equal(physicalCableRecords.reduce((sum,s)=>sum+s.serviceOverflows,0),0);
 for(const s of physicalCableRecords)if(s.schema==='aidc.patch-cable-geometry/3'){assert.equal(s.cordCount+s.localCordCount,s.jacketCount);}
 for(const s of physicalCableRecords)if(s.reservedLocalCordCount!==undefined){assert.ok(Number.isInteger(s.reservedLocalCordCount)&&s.reservedLocalCordCount>=0&&s.reservedLocalCordCount<=s.localCordCount);assert.equal(s.localRouteFailures,0);}
 for(const s of physicalCableRecords)if(s.plannedFanCount!==undefined){assert.ok(Number.isInteger(s.fanReservationFailures)&&s.fanReservationFailures>=0&&s.fanReservationFailures<=s.plannedFanCount);assert.ok(s.networkRouteCount?s.maximumServiceColumns>=1&&s.maximumServiceColumns<=s.networkRouteCount:s.maximumServiceColumns>=0&&s.maximumServiceColumns<=2);}
}
const data=groups.groups.filter(g=>g.fabricKey==='scale-out').sort((a,b)=>a.uStart-b.uStart),units=[...new Set(data.map(g=>g.uStart))];
assert.ok(units.length>0);const unit=units[Math.floor(units.length/2)],node=data.filter(g=>g.uStart===unit);
const cable=node[0],bmc=groups.groups.find(g=>g.uStart===unit&&g.fabricKey==='oob');assert.ok(bmc,'A rear management lead is required');
const full=rackCableGroups(project,analysis,rack.hallId,{detail:true,limit:65536});assert.equal(full.omitted,0);
const currentModel=physicalCableRecords.length&&physicalCableRecords.every(s=>s.geometryModel===RACK_CABLE_GEOMETRY_MODEL),physical=currentModel?physicalRackJackets(project,full.groups):null;
const actualPoints=g=>physical?.get(physicalJacketKey(g))?.points??g.points,cablePoints=actualPoints(cable);
const v=p=>new THREE.Vector3(p.x,p.z,-p.y),up=new THREE.Vector3(0,1,0),angle=rack.rotationDeg*Math.PI/180,right=new THREE.Vector3(Math.cos(angle),0,-Math.sin(angle));
const front=g=>new THREE.Vector3(-Math.sin(g.rotationDeg*Math.PI/180),0,-Math.cos(g.rotationDeg*Math.PI/180));
const manager=v(physical?.get(physicalJacketKey(cable))?.frontRun?.stem??cablePoints[3]),sign=Math.sign(manager.clone().sub(v({...rack.position,z:rack.elevation??0})).dot(right))||1;
const pose=(name,target,offset,port)=>({name,position:target.clone().add(offset).toArray(),target:target.toArray(),up:[0,1,0],verticalFovDeg:45,nearM:.02,farM:source.review.camera.farM,rackId:rack.id,port});
const socketCenter=node.reduce((sum,g)=>sum.add(v(g.socketPoint)),new THREE.Vector3()).multiplyScalar(1/node.length);
const shots=[
 pose('nic-service-bends',socketCenter,front(cable).multiplyScalar(.65).addScaledVector(up,.12),node.map(g=>g.port).join(', ')),
 pose('internal-manager-entry',manager,front(cable).multiplyScalar(.50).addScaledVector(right,-sign*.20).addScaledVector(up,.12),cable.port),
 pose('roof-tray-entry',v(cablePoints[4]),front(cable).multiplyScalar(.70).addScaledVector(right,-sign*.08).addScaledVector(up,.24),cable.port),
 pose('roof-connection-face',v(cablePoints.at(-1)),front(cable).multiplyScalar(.65).addScaledVector(up,.18),cable.port),
 pose('rear-management-bend',v(bmc.socketPoint),front(bmc).multiplyScalar(.55).addScaledVector(up,.08),bmc.port),
];
if(physical){
 const seen=new Set();for(const cord of physicalRackCords(physical.values()).values()){
  const j=cord.representative;if(!j.localCord||seen.has(j.group.rackId))continue;seen.add(j.group.rackId);
  const view=pose(`local-patch-${seen.size}`,cord.path.getPoint(.5),front(j.group).multiplyScalar(.55).addScaledVector(up,.08),cord.ends.map(e=>e.group.port).join(' / '));view.rackId=j.group.rackId;shots.push(view);
 }
 const catalog=resolveCatalog(project),categories=new Set();for(const j of physical.values()){
  const device=project.equipment.find(e=>e.id===j.group.rackId),category=device&&catalog.items.get(device.catalogId)?.category;
  if(!['cpu-rack','storage-rack'].includes(category)||categories.has(category)||!j.fanFits)continue;categories.add(category);
  const view=pose(`compute-service-${categories.size}`,v(j.points[0]),front(j.group).multiplyScalar(.65).addScaledVector(up,.12),j.group.port);view.rackId=j.group.rackId;shots.push(view);
  const item=catalog.items.get(device.catalogId),load=analysis.network.rackLoads.find(l=>l.rackId===device.id),map=rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity}),nodes=rackDeviceLayout(item,map,id=>catalog.items.get(id)).devices.filter(d=>['server','storage'].includes(d.kind)),node=nodes[Math.floor(nodes.length/2)],a=device.rotationDeg*Math.PI/180;
  assert.ok(node,'Missing compute chassis for inspection');
  const outward=new THREE.Vector3(-Math.sin(a),0,-Math.cos(a)),center=v({x:device.position.x-Math.sin(a)*node.frontM,y:device.position.y+Math.cos(a)*node.frontM,z:(device.elevation??0)+node.centerM});
  const rear=center.clone().addScaledVector(outward,-node.depthM),kind=category==='cpu-rack'?'cpu':'storage';
  for(const [face,target,direction]of [['front',center,1],['rear',rear,-1]]){const close=pose(`compact-${kind}-${face}`,target,outward.clone().multiplyScalar(.42*direction).addScaledVector(up,.025),`${map.unit}${node.slot.uStart}`);close.rackId=device.id;shots.push(close);}
 }
}
let routingClearance;
if(values['clearance-report']){
 const bytes=await readFile(resolve(values['clearance-report'])),report=JSON.parse(bytes);
 assert.equal(report.schema,'aidc.cable-clearance/1');assert.equal(report.coordinates,'scene-Y-up');
 assert.equal(report.projectSha256,hash(projectBytes),'Clearance report project differs from this inspection');
 for(const file of CABLE_PLANNER_SOURCES)assert.equal(report.geometrySourceFiles?.[file],hash(await readFile(file)),'Clearance report geometry code differs from this checkout');
 assert.ok(physicalCableRecords.length&&physicalCableRecords.every(record=>record.geometryModel===report.geometryModel),'Clearance report geometry model differs from supplied GLB');
 const all=full;
 const focused=report.rackWitnesses.find(w=>w.a.rackId===rack.id),other=report.rackWitnesses.find(w=>w.a.rackId!==rack.id);
 for(const [i,witness]of [focused,other].filter(Boolean).entries()){
  assert.ok(witness.point.length===3&&witness.point.every(Number.isFinite),'Invalid clearance point');
  const group=all.groups.find(g=>g.rackId===witness.a.rackId&&g.port===witness.a.port);assert.ok(group,'Clearance witness port is absent from this project');
  const target=new THREE.Vector3().fromArray(witness.point),view=pose(`clearance-witness-${i+1}`,target,front(group).multiplyScalar(.38).addScaledVector(up,.06),`${witness.a.port} / ${witness.b.port}`);
  view.rackId=group.rackId;shots.push(view);
 }
 routingClearance={report:resolve(values['clearance-report']),reportSha256:hash(bytes),sampledSeparationPass:report.sampledSeparationPass,bendContinuityPass:report.bends.continuityPass,penetratingJacketPairs:report.penetratingJacketPairs,roofBends:report.roofBends??null,gpuRacks:report.gpuRacks??null,computeRacks:report.computeRacks??null,geometrySourceFiles:report.geometrySourceFiles,scope:'Current planner diagnostics for this project/code. These are inspection targets, not an audit reconstructed from the supplied GLB mesh.'};
}
await mkdir(output,{recursive:true});const posesPath=resolve(output,'poses.json');
await writeFile(posesPath,JSON.stringify({sourceSha256,projectSha256:hash(projectBytes),shots},null,2));
const captures=[];
for(const profile of profiles){
 console.log('[cable inspection] '+profile);const dir=resolve(output,profile);await mkdir(dir,{recursive:true});let log='';
 const args=['--path',resolve('engines/godot'),...(profile==='compatibility'?['--rendering-method','gl_compatibility']:[]),'--script','res://tests/fidelity_cable_inspection_test.gd','--',`--handoff=${scenePath}`,`--poses=${posesPath}`,`--output=${dir}`,`--quality=${profile==='high'?'high':'normal'}`,`--mesh-lod=${values['mesh-lod']}`];
 const child=spawn(engine,args,{windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});
 for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{log+=b.toString();});
 const timer=setTimeout(()=>child.kill(),240000);
 const code=await new Promise((done,reject)=>{child.once('error',reject);child.once('exit',done);}).finally(async()=>{clearTimeout(timer);await writeFile(resolve(dir,'native.log'),log);});
 assert.equal(code,0,log.slice(-4000));assert.doesNotMatch(log,/(?:^|\n)(?:SCRIPT )?ERROR:/);
 const report=JSON.parse(await readFile(resolve(dir,'cable-inspection.json')));
 assert.equal(report.passed,true);assert.equal(report.source_sha256,sourceSha256);assert.equal(report.renderer,profile==='compatibility'?'gl_compatibility':'forward_plus');
 assert.equal(report.features.geometry_detail,values['mesh-lod']);
 if(captures.length)assert.deepEqual(report.geometry,captures[0].geometry);
 for(const shot of report.shots)assert.deepEqual([shot.width,shot.height],[source.review.output.width,source.review.output.height]);
 captures.push({profile,renderer:report.renderer,adapter:report.adapter,geometry:report.geometry,checks:report.checks,report:resolve(dir,'cable-inspection.json')});
 console.log('[cable inspection] passed '+profile);
}
assert.equal(hash(await readFile(scenePath)),sourceSha256);assert.equal(hash(await readFile(projectPath)),hash(projectBytes));
await writeFile(resolve(output,'review.json'),JSON.stringify({passed:true,project:projectPath,projectSha256:hash(projectBytes),source:scenePath,sourceSha256,shots,meshLod:values['mesh-lod'],physicalCableRecords,routingClearance,output:source.review.output,captures,scope:'Passed means render/camera/source checks only. Poses derive from the supplied project; optional clearance witnesses retain their separate failing status. Source files preserved. This does not certify physical cable packing.'},null,2));
console.log(JSON.stringify({passed:true,output,sourceSha256}));

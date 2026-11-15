import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import * as THREE from 'three';
import {analyzeProject,rackCableGroups,inspectSceneGlb} from '../../packages/core/src/index.ts';

const {values}=parseArgs({options:{project:{type:'string'},scene:{type:'string'},engine:{type:'string'},output:{type:'string',default:'_workspace/cable-inspection-review'},profiles:{type:'string',default:'normal,high,compatibility'},'mesh-lod':{type:'string',default:'adaptive'}}});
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
if(physicalCableRecords.length&&physicalCableRecords.every(s=>s.schema==='aidc.patch-cable-geometry/2')){
 const all=rackCableGroups(project,analysis,rack.hallId,{detail:true,limit:65536});assert.equal(all.omitted,0);
 const sockets=new Set(all.groups.map(g=>JSON.stringify([g.rackId,g.socketPoint,g.termination.form])));
 assert.equal(physicalCableRecords.reduce((sum,s)=>sum+s.jacketCount,0),sockets.size);
 assert.equal(physicalCableRecords.reduce((sum,s)=>sum+s.managerOverflows,0),0);
 assert.equal(physicalCableRecords.reduce((sum,s)=>sum+s.roofOverflows,0),0);
}
const data=groups.groups.filter(g=>g.fabricKey==='scale-out').sort((a,b)=>a.uStart-b.uStart),units=[...new Set(data.map(g=>g.uStart))];
assert.ok(units.length>0);const unit=units[Math.floor(units.length/2)],node=data.filter(g=>g.uStart===unit);
const cable=node[0],bmc=groups.groups.find(g=>g.uStart===unit&&g.fabricKey==='oob');assert.ok(bmc,'A rear management lead is required');
const v=p=>new THREE.Vector3(p.x,p.z,-p.y),up=new THREE.Vector3(0,1,0),angle=rack.rotationDeg*Math.PI/180,right=new THREE.Vector3(Math.cos(angle),0,-Math.sin(angle));
const front=g=>new THREE.Vector3(-Math.sin(g.rotationDeg*Math.PI/180),0,-Math.cos(g.rotationDeg*Math.PI/180));
const manager=v(cable.points[3]),sign=Math.sign(manager.clone().sub(v({...rack.position,z:rack.elevation??0})).dot(right))||1;
const pose=(name,target,offset,port)=>({name,position:target.clone().add(offset).toArray(),target:target.toArray(),up:[0,1,0],verticalFovDeg:45,nearM:.02,farM:source.review.camera.farM,rackId:rack.id,port});
const socketCenter=node.reduce((sum,g)=>sum.add(v(g.socketPoint)),new THREE.Vector3()).multiplyScalar(1/node.length);
const shots=[
 pose('nic-service-bends',socketCenter,front(cable).multiplyScalar(.65).addScaledVector(up,.12),node.map(g=>g.port).join(', ')),
 pose('internal-manager-entry',manager,front(cable).multiplyScalar(.50).addScaledVector(right,-sign*.20).addScaledVector(up,.12),cable.port),
 pose('roof-tray-entry',v(cable.points[4]),front(cable).multiplyScalar(.70).addScaledVector(right,-sign*.08).addScaledVector(up,.24),cable.port),
 pose('roof-connection-face',v(cable.points.at(-1)),front(cable).multiplyScalar(.65).addScaledVector(up,.18),cable.port),
 pose('rear-management-bend',v(bmc.socketPoint),front(bmc).multiplyScalar(.55).addScaledVector(up,.08),bmc.port),
];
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
await writeFile(resolve(output,'review.json'),JSON.stringify({passed:true,project:projectPath,projectSha256:hash(projectBytes),source:scenePath,sourceSha256,shots,meshLod:values['mesh-lod'],physicalCableRecords,output:source.review.output,captures,scope:'Poses derived from the supplied project and matched focus ID. Source files preserved. Render inspection complements sampled geometry tests; it does not certify every cable-to-cable clearance.'},null,2));
console.log(JSON.stringify({passed:true,output,sourceSha256}));

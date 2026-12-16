import {expect,it} from 'vitest';
import * as T from 'three';
import {createGpuExampleProject,analyzeProject,resolveCatalog,rackCableGroups} from '../../../packages/core/src/index.ts';
import {physicalRackJackets} from '../../web/src/viewer/physicalRackJackets.ts';
import {physicalRackCords} from '../../web/src/viewer/cableGeometry.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';
import {rackBundleTies} from '../../web/src/viewer/rackBundleTies.ts';
import {auditCableClearance} from '../../../tools/quality/cable-clearance.ts';
import {auditMountingClearance} from '../../../tools/quality/rack-mounting-clearance.ts';

function fixture(count:number,category:'gpu-rack'|'network-rack',rackId?:string){
 const project=createGpuExampleProject('mi355x',count),catalog=resolveCatalog(project);
 const rack=project.equipment.find(e=>catalog.items.get(e.catalogId)?.category===category&&(!rackId||e.id===rackId))!;
 const item=catalog.items.get(rack.catalogId)!;
 const world=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0);
 const view=rackCableGroups(project,analyzeProject(project),rack.hallId,{rackIds:[rack.id],detail:true,limit:65536});
 const members=[...physicalRackJackets(project,view.groups).values()];
 const traces=[...physicalRackCords(members).values()].map(({key,representative:j,path})=>({
  key,rackId:rack.id,port:j.group.port,radiusM:j.radiusM,path
 }));
 return {members,world,dims:item.dims,traces};
}

it.each(['gpu-rack','network-rack'] as const)('gathers %s leads inside both front rails and wraps without piercing jackets',category=>{
 const {members,world,dims,traces}=fixture(512,category);
 const network=category==='network-rack',inverse=world.clone().invert();
 const stems=members.filter(j=>j.group.routing==='overhead'&&(network?j.serviceRoute:j.serviceArcHandleM)).map(j=>{
  const p=j.points[3],v=new T.Vector3(p.x,p.z,-p.y).applyMatrix4(inverse);
  return {x:v.x,depth:-v.z,r:j.radiusM};
 });
 for(const side of [-1,1]){
  const bank=stems.filter(p=>Math.sign(p.x)===side&&(network||p.depth>0));
  expect(bank.length).toBeGreaterThan(40);
  expect(Math.min(...bank.map(p=>p.depth))).toBeGreaterThan(network?0:.33);
  expect(Math.max(...bank.map(p=>Math.abs(p.x)+p.r))).toBeLessThan(dims.w/2-.014);
  if(!network)expect(new Set(bank.map(p=>p.x.toFixed(5))).size).toBe(3);
 }
 const ties=rackBundleTies(members,world,dims,network);
 try{
  expect(ties.length).toBeGreaterThan(1);
  const audit=auditMountingClearance(ties.map(geometry=>({name:'strap',geometry})),traces);
  expect(audit.contacts).toEqual([]);
 }finally{ties.forEach(g=>g.dispose());}
},30000);

it('clears protruding uplinks and all eight local patches on a mixed management switch stack',()=>{
 const {members,traces}=fixture(1024,'network-rack','eq-du01-a-fen02');
 const local=members.filter(j=>j.localCord);
 expect(local).toHaveLength(16);
 expect(local.every(j=>j.localCord?.clearanceFits&&j.localCord.segments)).toBe(true);
 expect(auditCableClearance(traces,{curveStepM:.0015,toleranceM:0}).penetratingJacketPairs).toBe(0);
},30000);

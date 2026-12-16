import {expect,it} from 'vitest';
import * as T from 'three';
import {analyzeProject,cableViewRuns,createGpuExampleProject,findCatalogItem,pipeOdM,rackCableGroups,
  TrayRouteNetwork,type CableTray,type PipeNetwork,type Vec3} from '../../../packages/core/src/index.ts';
import {clearTrayRoute,trayCableRoutePaths,trayRunSections} from '../../web/src/viewer/trayCableRouting.ts';
import {cablePipeNetwork,CableObstacles} from '../../web/src/viewer/cableObstacles.ts';
import {collectorLead,collectorPoint} from '../../web/src/viewer/cableCollector.ts';
import {physicalRackJackets} from '../../web/src/viewer/physicalRackJackets.ts';
import {physicalJacketPath} from '../../web/src/viewer/cableGeometry.ts';

const v=(p:Vec3)=>new T.Vector3(p.x,p.z,-p.y);
const configurations=[
  ['mi355x',128],['mi355x',512],['mi355x',1024],['mi355x',2048],
  ['helios-mi455x',72],['helios-mi455x',216],['helios-mi455x',1008],
  ['gb300-nvl72',72],['gb300-nvl72',144],['gb200-nvl72',576],
  ['dgx-b300',32],['dgx-b300',576],['vr-nvl72',576],
] as const;

it.each(configurations)('keeps %s × %i on registered trays and seats the jackets at their connector exits', (gpu,count)=>{
  const project=createGpuExampleProject(gpu,count),hall=project.halls[0],analysis=analyzeProject(project);
  const network=cablePipeNetwork(project,hall,analysis),obstacles=new CableObstacles(hall,project.equipment,network);
  const runs=cableViewRuns(project,analysis,'all').filter(r=>r.fromId!==r.toId);
  const result=trayCableRoutePaths(hall,project.equipment,runs,project.trays,
    {allEquipment:project.equipment,trunkSleeves:analysis.network.penetrations,containments:project.containments},network);
  expect(result.record.failures).toEqual([]);
  expect(result.paths.length).toBeGreaterThan(0);
  for(const bundle of result.paths){
    const route=bundle.registered!;
    const {path,span}=trayRunSections(bundle.points,route,bundle.envelopeM);
    expect(obstacles.hit(path,bundle.envelopeM)?.id).toBeUndefined();
    expect(span).toBeDefined();
    // A narrow management branch elsewhere must not lift the intake over
    // a wide local side rail when the cabinet already lies inside it.
    for(const [side,index] of [[0,0],[1,-1]] as const){
      const p=bundle.points.at(index)!,axis=route.backbone.at(index)!;
      if(Math.hypot(p.x-axis.x,p.y-axis.y)+bundle.envelopeM+.015<route.intakeWidthsM![side]/2){
        expect(path.curves.at(index)).toBeInstanceOf(T.CubicBezierCurve3);
      }
    }
    const centres=route.centres.map(v),axes=route.backbone.map(v);
    const above=centres[0].y-axes[0].y;
    const segments=axes.slice(1).map((p,i)=>new T.Line3(axes[i],p));
    for(const [i,line] of segments.entries()){
      const delta=line.delta(new T.Vector3()),travel=centres[i+1].clone().sub(centres[i]);
      expect(delta.dot(travel)).toBeGreaterThan(0);
      if(Math.hypot(delta.x,delta.z)<1e-6)expect(Math.hypot(travel.x,travel.z)).toBeLessThan(1e-6);
    }
    // Independent fixed-step oracle, including corners rather than just graph vertices.
    let worst=0;
    for(const curve of span!.curves)for(const point of curve.getPoints(Math.ceil(curve.getLength()/.012))){
      point.y-=above;
      worst=Math.max(worst,Math.min(...segments.map(line=>line.closestPointToPoint(point,true,new T.Vector3()).distanceTo(point))));
    }
    expect(worst+bundle.envelopeM+.006).toBeLessThanOrEqual(route.minimumWidthM/2);
  }

  const ids=project.equipment.filter(e=>e.hallId===hall.id&&findCatalogItem(e.catalogId)?.category==='gpu-rack').map(e=>e.id);
  // Exercise the opposite row and a crowded return header as well as the first rack.
  const rackIds=gpu==='mi355x'?[...new Set([ids[0],ids.at(-1)!,...ids.filter(id=>id.endsWith('-b-05'))])]:[ids[0]];
  const view=rackCableGroups(project,analysis,hall.id,{rackIds,detail:true,limit:65536});
  const jackets=physicalRackJackets(project,view.groups);
  expect(jackets.size).toBeGreaterThan(0);
  for(const j of jackets.values()){
    const path=physicalJacketPath(j),start=path.getPoint(0),axis=start.clone().sub(v(j.group.socketPoint));
    expect(axis.length()).toBeCloseTo(j.group.termination.exitM,7);
    expect(start.distanceTo(v(j.group.points[0]))).toBeLessThan(1e-7);
    expect(axis.normalize().dot(path.getTangent(0))).toBeGreaterThan(.999);
    expect(obstacles.hit(path,j.radiusM,j.group.rackId)?.id).toBeUndefined();
    if(j.group.routing!=='overhead')continue;
    expect(j.roofFits).toBe(true);
    const end=path.getPoint(1),target=v(collectorPoint(j.group.points.at(-1)!,hall,project.trays));
    const lead=collectorLead(end,target,j.radiusM,obstacles)!;
    expect(lead.getPoint(0).distanceTo(end)).toBeLessThan(1e-7);
    expect(lead.getPoint(1).distanceTo(target)).toBeLessThan(1e-7);
    expect(path.getTangent(1).dot(lead.getTangent(0))).toBeGreaterThan(.999);
  }
},30000);

it('changes lane around a pipe, and rejects a complete blockage instead of drawing through a rack',()=>{
  const project=createGpuExampleProject('mi355x',128),hall=project.halls[0];
  const point=(x:number,y:number,z:number)=>({x,y,z});
  const tray:CableTray={id:'test',hallId:hall.id,kind:'row',points:[point(0,0,3),point(6,0,3)],widthM:.3};
  const graph=new TrayRouteNetwork([tray]),start=point(.5,0,2.5),end=point(5.5,0,2.5);
  const run=cablePipeNetwork(project,hall).runs[0];
  const pipes:PipeNetwork={hallId:hall.id,runs:[{...run,dnMM:50,points:[point(3,0,2.7),point(3,0,3.4)]}],fittings:[]};
  const result=clearTrayRoute(graph,new CableObstacles(hall,[],pipes),start,end,.01,4);
  expect(Math.abs(result.route!.centres[0].y)).toBeGreaterThan(pipeOdM(50)/2+.01);
  const rack={...project.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='gpu-rack')!,position:{x:3,y:0},elevation:1.5};
  const blocked=clearTrayRoute(graph,new CableObstacles(hall,[rack]),start,end,.01,4);
  expect(blocked.route).toBeUndefined();
  expect(blocked.failure).toBe('rack-interference');
});

it('keeps the rear channel for overflow behind the front bundles of a single-face switch bank',()=>{
  const project=createGpuExampleProject('helios-mi455x',1008),hall=project.halls[0],analysis=analyzeProject(project);
  const rack=project.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='network-rack')!;
  const view=rackCableGroups(project,analysis,hall.id,{rackIds:[rack.id],detail:true,limit:65536});
  const jackets=physicalRackJackets(project,view.groups);
  const obstacles=new CableObstacles(hall,project.equipment,cablePipeNetwork(project,hall,analysis));
  const angle=rack.rotationDeg*Math.PI/180,depth=findCatalogItem(rack.catalogId)!.dims.d;
  const rows=new Set<number>(),frontSides=new Set<number>();
  expect(jackets.size).toBeGreaterThan(1000);
  for(const j of jackets.values()){
    const p=j.points[3];
    const d=(p.y-rack.position.y)*Math.cos(angle)-(p.x-rack.position.x)*Math.sin(angle);
    if(j.frontRun){
      const {stem}=j.frontRun;
      const x=stem.x-rack.position.x,y=stem.y-rack.position.y;
      frontSides.add(Math.sign(x*Math.cos(angle)+y*Math.sin(angle)));
      const riserDepth=y*Math.cos(angle)-x*Math.sin(angle);
      expect(riserDepth+j.radiusM).toBeLessThan(depth/2);
      expect(d).toBeLessThan(riserDepth-j.radiusM);
      expect(d-j.radiusM).toBeGreaterThan(depth/2-.1);
    }else{
      rows.add(d);
      expect(Math.abs(d)+j.radiusM).toBeLessThan(depth/2-.16);
    }
    expect(j.serviceFits&&j.managerFits&&j.roofFits).toBe(true);
    const path=physicalJacketPath(j);
    expect(path.getPoint(0).distanceTo(v(j.group.points[0]))).toBeLessThan(1e-7);
    expect(obstacles.hit(path,j.radiusM,rack.id)).toBeUndefined();
  }
  expect(frontSides).toEqual(new Set([-1,1]));
  expect(Math.min(...rows)).toBeLessThan(0);
  expect(Math.max(...rows)).toBeGreaterThan(0);
},30000);

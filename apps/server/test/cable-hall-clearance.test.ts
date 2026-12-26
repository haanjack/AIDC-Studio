import {expect,it} from 'vitest';
import * as T from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {analyzeProject,buildHallPrims,cableViewRows,cableViewRuns,createGpuExampleProject,findCatalogItem,pipeOdM,rackCableGroups,
  TrayRouteNetwork,type CableTray,type PipeNetwork,type Vec3} from '../../../packages/core/src/index.ts';
import {clearTrayRoute,trayCableRoutePaths,trayRunSections} from '../../web/src/viewer/trayCableRouting.ts';
import {cablePipeNetwork,CableObstacles} from '../../web/src/viewer/cableObstacles.ts';
import {auditMountingClearance} from '../../../tools/quality/rack-mounting-clearance.ts';
import {buswayParts,disposeParts,pipeParts,trayParts} from '../../web/src/viewer/geometry/primMeshes.ts';
import {jacketCollector,collectorLead,collectorPoint,trayForkArm} from '../../web/src/viewer/cableCollector.ts';
import {trayDropTies} from '../../web/src/viewer/rackBundleTies.ts';
import {physicalRackJackets} from '../../web/src/viewer/physicalRackJackets.ts';
import {connectedRackCable} from '../../web/src/viewer/connectedRackCable.ts';
import {physicalJacketPath} from '../../web/src/viewer/cableGeometry.ts';
import {trayJacketSampleGeometry} from '../../web/src/viewer/assets/industrialGeometry.ts';
import {rackEntryLayout,trayBundleEnvelope} from '../../web/src/viewer/trayPacking.ts';

const v=(p:Vec3)=>new T.Vector3(p.x,p.z,-p.y);
it.each([[.285,.5,0],[.57,.41,Math.PI/2]])('ties both sloping arms and the common tray stem at half-span %f', (span,rise,angle)=>{
  const obstacles=new CableObstacles(createGpuExampleProject('mi355x',128).halls[0],[]);
  const rackId='fork',roof=2.3,guide=new T.Vector3(0,roof+rise,0);
  obstacles.roofs.set(rackId,roof);
  const lateral=new T.Vector3(Math.cos(angle),0,Math.sin(angle));
  const drops=[-1,1].map(side=>{
    const start=lateral.clone().multiplyScalar(side*span).setY(roof-.04);
    const path=trayForkArm(start,guide,rackId,.02,obstacles)!;
    expect(path.getPoint(0).distanceTo(start)).toBeLessThan(1e-7);
    expect(path.getPoint(1).distanceTo(guide)).toBeLessThan(1e-7);
    expect(path.getTangent(0).y).toBeGreaterThan(.999);
    expect(path.getTangent(1).y).toBeGreaterThan(.999);
    // From the roof slot towards the tray the centreline must never
    // dip. A local maximum here would leave a hump above the opening.
    for(const curve of path.curves){
      const samples=curve.getPoints(32);
      expect(samples.every((p,i)=>!i||p.y>=samples[i-1].y-1e-9)).toBe(true);
    }
    const supported=path.curves.find(c=>c instanceof T.LineCurve3&&Math.abs(c.getTangent(0).y)<.001)!;
    const turn=path.curves[path.curves.indexOf(supported)-1];
    expect(turn.getPoint(0).y).toBeLessThan(roof);
    expect(turn.getTangent(0).y).toBeGreaterThan(.999);
    expect(supported.getLength()).toBeGreaterThan(.01);
    expect(supported.getPoint(0).y-.02-roof).toBeCloseTo(.002,6);
    for(let i=1;i<path.curves.length;i++){
      expect(path.curves[i-1].getTangent(1).dot(path.curves[i].getTangent(0))).toBeGreaterThan(.999);
    }
    const lift=path.curves[path.curves.indexOf(supported)+1];
    expect(lift.getPoints(48).every(p=>p.y>=roof+.02)).toBe(true);
    return {rackId,path,radius:.02,count:20};
  });
  const bands=trayDropTies(drops,obstacles);
  try{
    const offsets=bands.map(g=>{
      g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(roof);
      return g.boundingBox!.getCenter(new T.Vector3()).dot(lateral);
    });
    expect(offsets.filter(x=>Math.abs(x)<.001)).toHaveLength(1);
    for(const sign of [-1,1])expect(offsets.filter(x=>sign*x>.04).length).toBeGreaterThanOrEqual(2);
    expect(trayDropTies([{...drops[0],count:1}],obstacles)).toHaveLength(0);
  }finally{for(const band of bands)band.dispose();}
});

it.each([[0,82],[90,82],[90,256]])('fits the original slot at %i degrees with %i sampled strands', (rotationDeg,count)=>{
  const obstacles=new CableObstacles(createGpuExampleProject('mi355x',128).halls[0],[]);
  const roof=2.3,radius=.0022,angle=rotationDeg*Math.PI/180;
  obstacles.roofs.set('switch',roof);
  const width=new T.Vector3(Math.cos(angle),0,-Math.sin(angle));
  const axis=new T.Vector3(Math.sin(angle),0,Math.cos(angle));
  obstacles.roofSlots.set('switch',{center:axis.clone().multiplyScalar(.105),axis});
  const start=width.clone().multiplyScalar(.2705).setY(roof-.13);
  const end=new T.Vector3(.105*Math.sin(angle),roof+.5,.105*Math.cos(angle));
  const path=trayForkArm(start,end,'switch',trayBundleEnvelope(radius,count),obstacles,rackEntryLayout(radius,count).halfDepth)!;
  expect(path.curves[1].getTangent(1).dot(axis)).toBeGreaterThan(.999);
  for(const c of path.curves){
    const samples=c.getPoints(24);
    expect(samples.every((p,i)=>!i||p.y>=samples[i-1].y-1e-8)).toBe(true);
  }
  const heights=Array.from({length:count},(_,i)=>.6+1.4*i/count);
  const g=trayJacketSampleGeometry(path,radius,count,true,count,8,{heights,rotationDeg});
  try{
    const pos=g.attributes.position,rings=pos.count/(count*9);
    expect(Number.isInteger(rings)).toBe(true);
    // The unmodified EIA skin ends 45 mm from the side, leaving
    // 31 mm between the sheet and the outer 14 mm fold.
    const tree=new MeshBVH(g);
    for(const [inset,span] of [[.007,.014],[.1725,.255]]){
      const plate=new T.BoxGeometry(span,.002,1.2);
      const matrix=new T.Matrix4().makeRotationY(angle).setPosition(width.clone().multiplyScalar(.3-inset).setY(roof-.001));
      try{expect(tree.intersectsGeometry(plate,matrix)).toBe(false);}finally{plate.dispose();}
    }
    const section:T.Vector3[]=[];
    let minimum=Infinity;
    for(let j=0;j<count;j++){
      const points=Array.from({length:rings},(_,i)=>{
        const k=(j*rings+i)*9;
        return new T.Vector3().fromBufferAttribute(pos,k).lerp(new T.Vector3().fromBufferAttribute(pos,k+4),.5);
      });
      expect(points[0].distanceTo(start.clone().setY(heights[j]))).toBeLessThan(1e-6);
      const entry=points.find(p=>Math.abs(p.y-start.y)<1e-6)!;
      expect(Math.abs(entry.dot(width)-.2705)+radius).toBeLessThan(.015);
      for(const other of section)minimum=Math.min(minimum,other.distanceTo(entry));
      section.push(entry);
      for(let i=1;i<points.length-1;i++){
        const a=points[i-1],b=points[i],c=points[i+1];
        if(b.y<roof-.04||b.y>roof+.1)continue;
        const u=b.clone().sub(a),v=c.clone().sub(b);
        expect(u.dot(v)).toBeGreaterThan(0);
        const r=u.length()*v.length()*a.distanceTo(c)/(2*u.cross(v).length());
        expect(r).toBeGreaterThan(.02);
      }
    }
    expect(minimum).toBeGreaterThanOrEqual(2*radius);
  }finally{g.dispose();}
});

const configurations=[
  ['mi355x',8],['mi355x-amd',8],['mi355x-amd',64],['dgx-b300',8],['gb200-nvl72',72],['vr-nvl72',72],
  ['mi355x',128],['mi355x',512],['mi355x',1024],['mi355x',2048],
  ['helios-mi455x',72],['helios-mi455x',216],['helios-mi455x',1008],
  ['gb300-nvl72',72],['gb300-nvl72',144],['gb200-nvl72',576],
  ['dgx-b300',32],['dgx-b300',576],['vr-nvl72',576],
] as const;

it.each(configurations)('keeps %s × %i on registered trays and seats the jackets at their connector exits', (gpu,count)=>{
  const project=createGpuExampleProject(gpu,count),hall=project.halls[0],analysis=analyzeProject(project);
  const network=cablePipeNetwork(project,hall,analysis),obstacles=new CableObstacles(hall,project.equipment,network);
  const scene=buildHallPrims(project,analysis,{hallId:hall.id,detail:'pod'});
  const installed=new CableObstacles(hall,project.equipment,network,scene.prims);
  const runs=cableViewRuns(project,analysis,'all').filter(r=>r.fromId!==r.toId);
  const result=trayCableRoutePaths(hall,project.equipment,runs,project.trays,
    {allEquipment:project.equipment,trunkSleeves:analysis.network.penetrations,containments:project.containments},network,scene.prims);
  expect(result.record.failures).toEqual([]);
  expect(result.paths.length).toBeGreaterThan(0);
  const visible=result.paths.reduce((sum,b)=>sum+b.sampleCount,0);
  expect(visible).toBeLessThanOrEqual(2400);
  if(gpu==='helios-mi455x'&&count===216){
    const trunks=result.paths.filter(b=>b.count===256);
    expect(trunks).toHaveLength(2);
    expect(trunks.every(b=>b.sampleCount>=128)).toBe(true);
  }
  const traces:{key:string;radiusM:number;path:T.CurvePath<T.Vector3>}[]=[];
  for(const bundle of result.paths){
    const route=bundle.registered!;
    const {path,span}=trayRunSections(bundle.points,route,bundle.envelopeM);
    expect(installed.hit(path,bundle.envelopeM)?.id).toBeUndefined();
    traces.push({key:bundle.runId,radiusM:bundle.envelopeM,path});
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
  if(gpu==='mi355x'&&count===128){
    // The first compute cabinet has a tap-off between the front entry
    // and the guide. Keep the lay on the roof while avoiding the box.
    const guide=installed.guides.get(ids[0])!,roof=installed.roofSkins.get(ids[0])!;
    const target=v(guide.a).setY(roof+.5);
    const start=target.clone().add(new T.Vector3(.71,-.54,-.27));
    const arm=trayForkArm(start,target,ids[0],.01,installed)!;
    expect(installed.hit(arm,.01,ids[0])).toBeUndefined();
    expect(arm.curves.some(c=>c.getLength()>.25&&Math.abs(c.getPoint(.5).y-roof-.012)<1e-6)).toBe(true);
  }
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
    const guide=installed.guides.get(j.group.rackId)!;
    const intake=v(collectorPoint(j.group.points.at(-1)!,hall,project.trays,guide));
    const joined=jacketCollector(j,intake,installed)!;
    expect(joined.getPoint(0).distanceTo(start)).toBeLessThan(1e-7);
    expect(joined.getPoint(1).distanceTo(intake)).toBeLessThan(1e-7);
    expect(joined.getTangent(1).y).toBeGreaterThan(.999);
    traces.push({key:j.key,radiusM:j.radiusM,path:joined});
    const end=path.getPoint(1),target=v(collectorPoint(j.group.points.at(-1)!,hall,project.trays));
    const lead=collectorLead(end,target,j.radiusM,obstacles)!;
    expect(lead.getPoint(0).distanceTo(end)).toBeLessThan(1e-7);
    expect(lead.getPoint(1).distanceTo(target)).toBeLessThan(1e-7);
    expect(path.getTangent(1).dot(lead.getTangent(0))).toBeGreaterThan(.999);
  }

  // Independent of the routing boxes. Include the joists above the rack,
  // the wider inter-tier junctions and the auxiliary power/coolant hardware.
  const parts=[...trayParts(scene.prims,{detailed:count===512||count===216,rodTop:hall.clearHeight}),
    ...buswayParts(scene.prims),...pipeParts(scene.prims)];
  try{
    const audit=auditMountingClearance(parts.map(p=>({name:p.primId??p.mat,geometry:p.g})),traces);
    expect(audit.contacts.slice(0,3)).toEqual([]);
    if(count===512||count===216){
      // Inspect the actual overview meshes too. They share a guide with
      // the individual port leads, but their sampled bundles are wider.
      const overview=buildRackCableGeometry(project,analysis,hall.id,[],undefined,
        {scene,detailed:true,includePortHardware:false});
      try{
        expect(overview.unroutedCollectors).toBe(0);
        expect(overview.dropTieCount).toBeGreaterThan(0);
        const bands=overview.dropTies!;
        bands.boundsTree=new MeshBVH(bands);
        const bundles=overview.buckets.flatMap(b=>b.tubes?[b.tubes]:[]);
        expect(bundles.length).toBeGreaterThan(0);
        const identity=new T.Matrix4();
        for(const part of parts)part.g.boundsTree=new MeshBVH(part.g);
        for(const geometry of bundles){
          const tree=new MeshBVH(geometry);
          expect(tree.intersectsGeometry(bands,identity)).toBe(false);
          const contacts=parts.filter(p=>tree.intersectsGeometry(p.g,identity));
          expect(contacts.map(p=>p.primId??p.mat)).toEqual([]);
        }
        expect(parts.filter(p=>bands.boundsTree!.intersectsGeometry(p.g,identity)).map(p=>p.primId)).toEqual([]);
      }finally{overview.dropTies?.dispose();for(const b of overview.buckets)b.tubes?.dispose();}
    }
  }finally{disposeParts(parts);}
},90000);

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

it('keeps a thousand switch leads in the front half with space behind the face bundles',()=>{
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
  expect(Math.min(...rows)).toBeGreaterThan(0);
  expect(rows.size).toBeGreaterThan(1);
},30000);

it('terminates each management link at the rear RJ45 socket of its own 1U server',()=>{
  const project=createGpuExampleProject('mi355x',128),hall=project.halls[0],analysis=analyzeProject(project);
  const rack=project.equipment.find(e=>e.catalogId==='mgmt-rack-42u')!;
  const rows=cableViewRows(project,analysis).filter(r=>r.state==='active'&&r.fromEndpoint.equipmentId===rack.id);
  const view=rackCableGroups(project,analysis,hall.id,{detail:true,rackIds:[rack.id]});
  const scene=buildHallPrims(project,analysis,{hallId:hall.id,detail:'pod'});
  expect(rows).toHaveLength(8);
  expect(view.groups).toHaveLength(8);
  for(let n=1;n<=8;n++){
    const port='MGMT'+n,row=rows.find(r=>r.fromEndpoint.port===port)!;
    const g=view.groups.find(group=>group.port===port)!;
    expect(row.fromU).toBe(41-n);
    expect(g.uStart).toBe(row.fromU);
    expect(g.termination.form).toBe('rj45');
    expect(g.fabricKey).toBe('oob');
    expect((g.rotationDeg-rack.rotationDeg+360)%360).toBe(180);
    expect(connectedRackCable(project,analysis,hall,row,scene)?.lengthM).toBeGreaterThan(0);
  }
},30000);

it('keeps a single lead low across the roof before its vertical rise',()=>{
 const obstacles=new CableObstacles(createGpuExampleProject('mi355x',128).halls[0],[]);
 const roof=2.3;
 obstacles.roofs.set('lead',roof);
 obstacles.roofSlots.set('lead',{axis:new T.Vector3(0,0,1),center:new T.Vector3(0,roof,0)});
 const a=new T.Vector3(-.31,roof-.055,0),b=new T.Vector3(0,roof+.5,0);
 const path=trayForkArm(a,b,'lead',.003,obstacles)!;
 const points=path.getPoints(32);
 expect(points.some(p=>p.x>-.23&&p.x<-.16&&p.y>=roof+.003&&p.y<roof+.03)).toBe(true);
 expect(path.getTangent(1).y).toBeGreaterThan(.99);
});

it('secures touching dense branches across their full section',()=>{
 const obstacles=new CableObstacles(createGpuExampleProject('mi355x',128).halls[0],[]);
 obstacles.roofs.set('dense',2.3);
 const drops=Array.from({length:320},(_,i)=>{
  const x=(i%40-19.5)*.004,z=Math.floor(i/40)*.004;
  const path=new T.CurvePath<T.Vector3>();
  for(let j=0;j<20;j++){
   const at=(k:number)=>new T.Vector3(x,2.35+k*.02,z+k*.014);
   path.add(new T.LineCurve3(at(j),at(j+1)));
  }
  return {rackId:'dense',path,radius:.0015,count:1};
 });
 const bands=trayDropTies(drops,obstacles);
 try{
  expect(bands.length).toBeGreaterThanOrEqual(2);
  for(const band of bands){
   band.computeBoundingBox();
   expect(band.boundingBox!.min.x).toBeLessThan(-.0795);
   expect(band.boundingBox!.max.x).toBeGreaterThan(.0795);
  }
 }finally{bands.forEach(b=>b.dispose());}
});

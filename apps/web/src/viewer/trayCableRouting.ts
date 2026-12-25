import {settleTray,trayFloor,type Loom} from './geometry/traySettlement.ts';
import {DressedTrayPath,trayStrandPoints} from './assets/industrialGeometry.ts';
import {separateSweeps,type Sweep} from './cableSeparation.ts';
import {collectorPoint} from './cableCollector.ts';
import {type RackCableGroup,findCatalogItem,TrayRouteNetwork,rackCableRoutePaths,findCableType,cableJacketProfile,type RegisteredTrayRoute,type Prim,type PipeNetwork,type Vec3} from '@aidc/core';
import * as T from 'three';
import {CableReservations} from './cableReservations.ts';
import {CableObstacles} from './cableObstacles.ts';
import {roundedPath,cableCapsulePoints} from './cableGeometry.ts';
import {packGuide,type GuideIntake,TRAY_STRAND_LIMIT,trayBundleEnvelope} from './trayPacking.ts';
export {TRAY_STRAND_LIMIT,trayBundleEnvelope};
// Give short runs their actual population first. Distribute the unused
// geometry budget to larger trunks without increasing jacket diameter.
export function traySampleLimit(counts:readonly number[],budget=2400){
  let remaining=budget;
  const ordered=[...counts].sort((a,b)=>a-b);
  for(const [i,n] of ordered.entries()){
    const share=Math.max(1,Math.floor(remaining/(ordered.length-i)));
    if(n>=share)return Math.min(TRAY_STRAND_LIMIT,share);
    remaining-=n;
  }
  return TRAY_STRAND_LIMIT;
}
const laneFor=(id:string)=>{let value=2166136261;for(const c of id)value=Math.imul(value^c.charCodeAt(0),16777619);return((value>>>0)/4294967295*2-1)*.8;};
/** Check the jacket envelope, including the rounded part of every bend. The
 * two free intakes may go over a rail. Only the supported span belongs here.
 * Distance to a segment is 1-Lipschitz, so half a chord plus its sag bound
 * covers the space between consecutive samples. */
export function traySpanFits(span:T.CurvePath<T.Vector3>,route:RegisteredTrayRoute,radius:number){
  const lift=route.centres[0].z-route.backbone[0].z;
  const points=route.backbone.map(p=>new T.Vector3(p.x,p.z+lift,-p.y));
  const axes=points.slice(1).map((p,i)=>new T.Line3(points[i],p)),closest=new T.Vector3();
  const room=route.minimumWidthM/2-radius-.006;
  if(room<=0)return false;
  for(const curve of span.curves){
    // One capsule is convex. A straight run with both ends in it is safe.
    if(curve instanceof T.LineCurve3&&axes.some(axis=>[curve.v1,curve.v2].every(p=>
      axis.closestPointToPoint(p,true,closest).distanceTo(p)<=room)))continue;
    const step=Math.min(.01,room*.45);
    for(const p of cableCapsulePoints(curve,.0002,step)){
      if(!axes.some(axis=>axis.closestPointToPoint(p,true,closest).distanceTo(p)<=room-step/2-.0002))return false;
    }
  }
  return true;
}

export function clearTrayRoute(network:TrayRouteNetwork,obstacles:CableObstacles,from:Vec3,to:Vec3,
    radiusM:number,ceilingM:number,fabricKey?:string,lane=0,occupied?:CableReservations):{route?:RegisteredTrayRoute;failure?:string;overlap?:number}{
  const options={fabricKey,radiusM,centerAboveDeckM:radiusM+.009,ceilingM,preferLocalIntakes:true};
  let failure:string|undefined;
  const blocked=new Set<string>();
  let best:RegisteredTrayRoute|undefined,overlap=Infinity;
  const tryLane=(laneFraction:number,exclude?:ReadonlySet<string>,lift=0)=>{
    const attempt=network.route(from,to,{...options,centerAboveDeckM:options.centerAboveDeckM+lift,laneFraction,exclude});
    const route=attempt.route;
    if(!route){failure??=attempt.failure;return;}
    const {path,span}=trayRunSections(route.points,route,radiusM);
    if(trayCurveAboveCeiling(path,radiusM,ceilingM)){failure='above-ceiling';return;}
    if(span&&!traySpanFits(span,route,radiusM)){failure='outside-tray';return;}
    const obstacle=obstacles.hit(path,radiusM);
    if(!obstacle){
      if(!occupied)return route;
      const score=occupied.overlap(occupied.sample(path.curves,'trial',radiusM+.001)!,overlap);
      if(score===0)return route;
      if(score<overlap){overlap=score;best=route;}
      return;
    }
    failure=obstacle.kind+'-interference';
    // Retry each used tray separately so an alternative can retain its feeders.
    for(const section of route.sections??[])blocked.add(section.trayId);
  };
  for(const candidate of new Set([lane,0,-lane,-.55,.55,-.9,.9])){
    const route=tryLane(candidate);
    if(route)return {route};
    if(failure==='no-start-tray'||failure==='no-end-tray'||failure==='disconnected-trays')break;
  }
  if(best){
    // Try the remaining vertical space below the 90 mm side rail.
    const lift=.09-2*radiusM-.014;
    if(lift>.005)for(const candidate of [0,-.38,.38,-.77,.77]){
      const route=tryLane(candidate,undefined,lift);
      if(route)return {route};
    }
    return {route:best,overlap};
  }
  for(const id of blocked){
    const route=tryLane(0,new Set([id]));
    if(route)return {route};
  }
  return {failure};
}

type BundleRequest={
  start:Vec3;end:Vec3;path:{runId:string};run?:{fabricKey?:string};
  bundle:{sampleCount:number;radius:number};
};

/** Calculate peak simultaneous occupancy over the shared fractions of each
 * segment. Leave room for the turns and for moving bundles past one another.
 * This is a display budget, independent of the engineering fill calculation.
 * Keep at least one sample on every run and use the same count at both ends. */
function limitTraySamples(bundles:BundleRequest[],network:TrayRouteNetwork,widths:Map<string,number>){
  const railHeight=.09,displayFraction=.47;
  const events=new Map<string,{at:number;delta:number;index:number;width:number}[]>();
  for(const [index,b] of bundles.entries()){
    const route=network.route(b.start,b.end,{fabricKey:b.run?.fabricKey,radiusM:b.bundle.radius,preferLocalIntakes:true}).route;
    for(const s of route?.sections??[]){
      const key=s.trayId+'/'+s.segmentIndex,changes=events.get(key)??[];
      const width=widths.get(s.trayId)!;
      changes.push({at:s.from,delta:1,index,width},{at:s.to,delta:-1,index,width});
      events.set(key,changes);
    }
  }
  const factors=bundles.map(()=>1);
  for(const changes of events.values()){
    const active=new Set<number>();
    let load=0;
    for(const e of changes.sort((a,b)=>a.at-b.at||a.delta-b.delta)){
      const {radius,sampleCount}=bundles[e.index].bundle;
      load+=e.delta*Math.PI*trayBundleEnvelope(radius,sampleCount)**2;
      if(e.delta<0)active.delete(e.index);
      else{
        active.add(e.index);
        const ratio=e.width*railHeight*displayFraction/load;
        if(ratio<1)for(const i of active)factors[i]=Math.min(factors[i],ratio);
      }
    }
  }
  const limited:string[]=[];
  for(const [i,{bundle,path}] of bundles.entries()){
    const count=Math.max(1,Math.round(bundle.sampleCount*factors[i]));
    if(count<bundle.sampleCount)limited.push(path.runId);
    bundle.sampleCount=count;
  }
  return limited;
}

/** Registered corridors replace the schematic backbone only. Cabinet collectors
 * and remote lane/breakout identities stay unbound; failed routes remain in the review record. */
export function trayCableRoutePaths(...args:[...Parameters<typeof rackCableRoutePaths>,networkPipes?:PipeNetwork,prims?:readonly Prim[],managers?:readonly RackCableGroup[],diameters?:Readonly<Record<string,number>>]){
  const [hall,items,runs,trays,options,pipes,prims,managers,diameters]=args;
  const legacy=rackCableRoutePaths(hall,items,runs,trays,options);
  const registered=(trays??[]).filter(t=>t.hallId===hall.id);
  const network=new TrayRouteNetwork(registered),byRun=new Map(runs.map(r=>[r.id,r]));
  const obstacles=new CableObstacles(hall,items,pipes,prims);
  const failures:{runId:string;reason:string}[]=[];
  const racks=new Set(items.filter(e=>e.hallId===hall.id&&findCatalogItem(e.catalogId)?.category.endsWith('-rack')).map(e=>e.id));
  const local=new Set(items.filter(e=>e.hallId===hall.id).map(e=>e.id));
  const limit=traySampleLimit(legacy.paths.map(p=>p.count));
  // Sort the drops by the side managers actually populated by this run.
  // A switch can serve both sides; average only within the same run.
  const feeds=new Map<string,{x:number;y:number;n:number}>();
  for(const g of managers??[])if(g.runId){
    const key=JSON.stringify([g.rackId,g.runId]);
    const feed=feeds.get(key)??{x:0,y:0,n:0};
    feed.x+=g.points[3].x;feed.y+=g.points[3].y;feed.n++;
    feeds.set(key,feed);
  }
  const intakes=new Map<string,GuideIntake[]>();
  const demand=new Map<string,number>();
  for(const path of legacy.paths){
    const run=byRun.get(path.runId);
    if(run)for(const id of [run.fromId,run.toId])demand.set(id,(demand.get(id)??0)+Math.min(limit,path.count));
  }
  const bundles=legacy.paths.map(path=>{
    const run=byRun.get(path.runId),profile=cableJacketProfile(run?findCableType(run.cableTypeId):undefined,run?diameters?.[run.cableTypeId]:undefined);
    const startId=run&&(local.has(run.fromId)?run.fromId:run.toId);
    const endId=run&&local.has(run.fromId)&&local.has(run.toId)?run.toId:undefined;
    const bundle={sampleCount:Math.min(limit,path.count),radius:profile.radiusM};
    const intake=(id:string|undefined,p:Vec3,peer:Vec3)=>{
      if(!id||!racks.has(id))return p;
      const guide=obstacles.guides.get(id),point={...collectorPoint(p,hall,trays,guide)};
      if(guide&&Math.hypot(p.x-guide.a.x,p.y-guide.a.y)<=.13){
        const entries=intakes.get(id)??[];
        // Prefer the side from which this run approaches the drop.
        const dx=peer.x-p.x,dy=peer.y-p.y,scale=.019/(Math.hypot(dx,dy)||1);
        let x=dx*scale,y=dy*scale;
        // A full switch guide serves several parallel arms per side.
        // Order those trunks by incoming lane rather than a shared mean.
        if(feeds.size&&!(run?.fabricKey==='scale-out'&&(demand.get(id)??0)>2*TRAY_STRAND_LIMIT)){
          let sx=0,sy=0,n=0;
          for(const key of path.sourceRunIds??[path.runId]){
            const feed=feeds.get(JSON.stringify([id,key]));
            if(feed){sx+=feed.x;sy+=feed.y;n+=feed.n;}
          }
          if(n){
            const a=sx/n-guide.a.x,b=sy/n-guide.a.y,k=.044/Math.max(.24,Math.hypot(a,b));
            x=a*k;y=b*k;
          }
        }
        entries.push({point,bundle,x,y});
        intakes.set(id,entries);
      }
      return point;
    };
    const from=path.points[0],to=path.points.at(-1)!;
    return {path,run,profile,bundle,startId,endId,start:intake(startId,from,to),end:intake(endId,to,from)};
  });
  const sectionLimitedRuns=limitTraySamples(bundles,network,new Map(registered.map(t=>[t.id,t.widthM])));
  const crowdedGuides:string[]=[];
  for(const [id,entries] of intakes)if(!packGuide(obstacles.guides.get(id)!,entries))crowdedGuides.push(id);
  const occupied=new CableReservations(.095);
  const paths=bundles.map(({path,run,profile,bundle,startId,endId,start,end})=>{
    // A narrow intake may admit fewer visible jackets than the wider deck.
    // Recheck the swept envelope before drawing a smaller sample.
    let {sampleCount}=bundle;
    const plan=(n:number)=>{
      const envelopeM=trayBundleEnvelope(profile.radiusM,n);
      return {envelopeM,result:clearTrayRoute(network,obstacles,start,end,envelopeM,hall.clearHeight,run?.fabricKey,laneFor(path.runId),occupied)};
    };
    let {result,envelopeM}=plan(sampleCount);
    while(!result.route&&sampleCount>32){
      sampleCount=Math.max(32,Math.floor(sampleCount*.75));
      ({result,envelopeM}=plan(sampleCount));
    }
    if(result.route){
      const curve=trayRunCurve(result.route.points,result.route,envelopeM);
      occupied.add(occupied.sample(curve.curves,path.runId,envelopeM+.001)!);
    }
    const blocked=!result.route&&(!!registered.length||!!obstacles.hit(trayRunCurve(path.points),envelopeM));
    if(!result.route)failures.push({runId:path.runId,reason:result.failure??'unresolved'});
    return {...path,overlap:result.overlap,startId,endId,fabricKey:run?.fabricKey,blocked,sampleCount,jacketRadiusM:profile.radiusM,envelopeM,registered:result.route,...(result.route?{points:result.route.points}:{})};
  });
  if(paths.length&&managers)dressTrayPaths(paths,hall.clearHeight,obstacles,prims??[]);
  const record={
    crowdedGuides,sectionLimitedRuns,
    // This conservative metric describes the initial reservations. The
    // rendered jacket audit checks the actual curves after separation.
    overlapBasis:'initial-envelope-reservations',
    overlappingEnvelopes:paths.filter(p=>p.overlap).map(p=>p.runId),
    schema:'aidc.tray-routing/1',hallId:hall.id,basis:'registered-centrelines/1',representation:'sampled-jackets-not-installed-cable-count',
    paths:paths.length,registeredPaths:paths.filter(p=>p.registered).length,fallbackPaths:failures.length,failures,invalidTrayIds:network.invalidTrayIds,
    maximumSampledStrands:TRAY_STRAND_LIMIT,diameterBasis:diameters&&Object.keys(diameters).length?'project-and-cable-medium':'shared-generic-cable-medium',
    physicalContinuity:'cabinet-collectors-and-breakouts-unbound',
  };
  return {...legacy,paths,record};
}

// Keep the display mesh out of the registered route record and its exports.
const dressedPaths=new WeakMap<RegisteredTrayRoute,DressedTrayPath>();
type TraySweepInput={registered?:RegisteredTrayRoute;points:readonly Vec3[];envelopeM:number;jacketRadiusM:number;sampleCount:number};

/** Move the whole bundle first, preserving the deck, rails and guide
 * tangents. Then separate its actual jackets, including its neighbours
 * on the same run. Geometry and the rack handoff share the resulting rings. */
function dressTrayPaths(paths:TraySweepInput[],ceiling:number,obstacles:CableObstacles,prims:readonly Prim[]){
  const sweeps=paths.flatMap(c=>{
    const route=c.registered;
    if(!route||route.centres.length===0)return [];
    const radius=c.envelopeM;
    const {path,span}=trayRunSections(c.points,route,radius);
    const points:T.Vector3[]=[],limits:T.Box3[]=[];
    const lift=route.centres[0].z-route.backbone[0].z;
    for(const curve of path.curves){
      const n=Math.max(1,Math.ceil(curve.getLength()/.046));
      for(let i=points.length?1:0;i<=n;i++){
        const p=curve.getPoint(i/n);
        if(points.length&&p.distanceToSquared(points.at(-1)!)<1e-10)continue;
        const box=new T.Box3().setFromCenterAndSize(p,new T.Vector3(.17,.16,.17));
        if(span?.curves.includes(curve)){
          box.min.y=Math.max(box.min.y,p.y-lift+radius+.007);
          box.max.y=Math.min(box.max.y,p.y-lift+.09-radius);
        }
        box.max.y=Math.min(box.max.y,ceiling-radius);
        points.push(p);limits.push(box);
      }
    }
    // Approach both guide loops vertically. Prevent the bend from
    // doubling back through its own endpoint as other lanes push it.
    for(const end of [0,points.length-1]){
      const dir=end?-1:1;
      for(let k=1;k<=3&&k+1<points.length;k++){
        const i=end+dir*k,p=points[i],src=points[end],h=p.y-src.y;
        if(h<=0)continue;
        const box=limits[i];
        box.min.y=Math.max(box.min.y,src.y+h*.88);
        box.max.y=Math.min(box.max.y,p.y+h*.55);
        if(k===1){
          for(const axis of ['x','z'] as const){
            box.min[axis]=Math.max(box.min[axis],p[axis]-h*.25);
            box.max[axis]=Math.min(box.max[axis],p[axis]+h*.25);
          }
        }
      }
    }
    obstacles.constrain(points,limits,radius);
    return [{route,radius,points,limits,c}];
  });
  separateSweeps(sweeps,'bundle');
  const strands:Sweep[]=[],looms:Loom[]=[];
  for(const s of sweeps){
    const {points,route,radius}=s;
    const curve=new DressedTrayPath();
    const tangent=points.map((p,i)=>!i?new T.Vector3(0,1,0):i===points.length-1?new T.Vector3(0,-1,0):
      points[i+1].clone().sub(p).normalize().add(p.clone().sub(points[i-1]).normalize()).normalize());
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],len=a.distanceTo(b);
      if(len<1e-7)continue;
      const direction=b.clone().sub(a).normalize();
      if(tangent[i-1].dot(direction)>.999999&&tangent[i].dot(direction)>.999999){
        const prev=curve.curves.at(-1);
        if(prev instanceof T.LineCurve3&&prev.getTangent(0).dot(direction)>.999999)prev.v2=b;
        else curve.add(new T.LineCurve3(a,b));
      }else curve.add(new T.CubicBezierCurve3(a,a.clone().addScaledVector(tangent[i-1],len/3),b.clone().addScaledVector(tangent[i],-len/3),b));
    }
    // Keep both control handles on the same side of nearby steelwork
    // as the chord. Tangent overshoot near a guide can be just a millimetre.
    if(obstacles.hit(curve,radius)){
      const probe=new T.CurvePath<T.Vector3>();
      for(const part of curve.curves)if(part instanceof T.CubicBezierCurve3){
        probe.curves=[part];
        for(let j=0;j<5&&obstacles.hit(probe,radius);j++){
          part.v1.lerp(part.v0,.6);part.v2.lerp(part.v3,.6);
        }
      }
    }
    const radiusM=s.c.jacketRadiusM;
    const sample=trayStrandPoints(curve,radiusM,s.c.sampleCount);
    curve.sample={radiusM,strands:sample};
    looms.push(curve.sample);
    for(const points of sample)strands.push({points,radius:radiusM});
    dressedPaths.set(route,curve);
  }
  settleTray(looms,prims);
  const floor=trayFloor(prims);
  for(const s of strands)s.floor=floor(s.points,s.radius);
  separateSweeps(strands,'jacket',obstacles);
}

/** Conservative control-hull height, including the outer sampled jacket. */
export function trayCurveAboveCeiling(path:T.CurvePath<T.Vector3>,envelopeM:number,ceilingM:number){return path.curves.some(curve=>{
 const controls=curve instanceof T.CubicBezierCurve3?[curve.v0,curve.v1,curve.v2,curve.v3]:curve instanceof T.QuadraticBezierCurve3?[curve.v0,curve.v1,curve.v2]:curve instanceof T.LineCurve3?[curve.v1,curve.v2]:curve.getPoints(64);
 return controls.some(point=>point.y+envelopeM>ceilingM);
});}

/** Waterfall intakes rise above a side rail before crossing, then settle onto
 * the deck. A vertical prefix/suffix is absorbed into the intake rather than
 * descending to its foot and reversing. No fitting/whole-harness certificate. */
export function trayRunCurve(points:readonly {x:number;y:number;z:number}[],registered?:RegisteredTrayRoute,envelopeM=.003){
  return (registered&&dressedPaths.get(registered))??trayRunSections(points,registered,envelopeM).path;
}
export function trayRunSections(points:readonly Vec3[],registered?:RegisteredTrayRoute,envelopeM=.003){
  const v=(p:{x:number;y:number;z:number})=>new T.Vector3(p.x,p.z,-p.y);
  if(!registered)return {path:roundedPath(points.map(v),.10)};
  const middle=registered.centres.map(v),decks=registered.backbone.map(p=>p.z),start=v(points[0]),end=v(points.at(-1)!);
  const vertical=(a:T.Vector3,b:T.Vector3)=>Math.hypot(a.x-b.x,a.z-b.z)<.000001;
  while(middle.length>1&&vertical(middle[0],middle[1])){middle.shift();decks.shift();}
  while(middle.length>1&&vertical(middle.at(-1)!,middle.at(-2)!)){middle.pop();decks.pop();}
  if(middle.length<2||middle.slice(1).reduce((length,p,i)=>length+p.distanceTo(middle[i]),0)<.20){
    const height=Math.max(start.y,end.y,...decks.map(deck=>deck+.09+.10+2*envelopeM+.005));
    return {path:roundedPath([start,new T.Vector3(start.x,height,start.z),new T.Vector3(end.x,height,end.z),end],.10)};
  }
  const bend=.10,rawEntry=middle[0].clone(),rawExit=middle.at(-1)!.clone(),entryY=Math.max(start.y,decks[0]+.09+bend+2*envelopeM+.005),exitY=Math.max(end.y,decks.at(-1)!+.09+bend+2*envelopeM+.005);
  const outside=(point:T.Vector3,side:0|1)=>{
    const anchor=registered.backbone.at(side===0?0:-1)!;
    const width=registered.intakeWidthsM?.[side]??registered.minimumWidthM;
    return Math.hypot(point.x-anchor.x,-point.z-anchor.y)>width/2-envelopeM-.015;
  };
  const first=middle[1].clone().sub(rawEntry).normalize(),last=rawExit.clone().sub(middle.at(-2)!).normalize(),entryStep=Math.min(.12,middle[1].distanceTo(rawEntry)*.25),exitStep=Math.min(.12,rawExit.distanceTo(middle.at(-2)!)*.25);
  middle[0].addScaledVector(first,entryStep);middle[middle.length-1].addScaledVector(last,-exitStep);
  const entry=middle[0],exit=middle.at(-1)!,path=new T.CurvePath<T.Vector3>(),up=new T.Vector3(0,1,0);
  if(outside(start,0))path.curves.push(...roundedPath([start,new T.Vector3(start.x,entryY,start.z),new T.Vector3(rawEntry.x,entryY,rawEntry.z),rawEntry,entry],bend).curves);
  else path.add(new T.CubicBezierCurve3(start,start.clone().addScaledVector(up,Math.max(.02,(entry.y-start.y)*.55)),entry.clone().addScaledVector(first,-entryStep),entry));
  const span=roundedPath(middle,Math.min(bend,(registered.minimumWidthM/2-envelopeM-.006)*1.5));
  path.curves.push(...span.curves);
  if(outside(end,1))path.curves.push(...roundedPath([exit,rawExit,new T.Vector3(rawExit.x,exitY,rawExit.z),new T.Vector3(end.x,exitY,end.z),end],bend).curves);
  else path.add(new T.CubicBezierCurve3(exit,exit.clone().addScaledVector(last,exitStep),end.clone().addScaledVector(up,Math.max(.02,(exit.y-end.y)*.55)),end));
  return {path,span};
}

export type TrayPlan=ReturnType<typeof trayCableRoutePaths>;

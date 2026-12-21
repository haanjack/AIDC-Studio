import {collectorPoint} from './cableCollector.ts';
import {findCatalogItem,TrayRouteNetwork,rackCableRoutePaths,findCableType,cableJacketProfile,type RegisteredTrayRoute,type Prim,type PipeNetwork,type Vec3} from '@aidc/core';
import * as T from 'three';
import {CableObstacles} from './cableObstacles.ts';
import {roundedPath,cableCapsulePoints} from './cableGeometry.ts';
import {TRAY_STRAND_LIMIT,trayBundleEnvelope} from './trayPacking.ts';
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
    radiusM:number,ceilingM:number,fabricKey?:string,lane=0):{route?:RegisteredTrayRoute;failure?:string}{
  const options={fabricKey,radiusM,centerAboveDeckM:radiusM+.009,ceilingM,preferLocalIntakes:true};
  let failure:string|undefined;
  const blocked=new Set<string>();
  const tryLane=(laneFraction:number,exclude?:ReadonlySet<string>)=>{
    const attempt=network.route(from,to,{...options,laneFraction,exclude});
    const route=attempt.route;
    if(!route){failure??=attempt.failure;return;}
    const {path,span}=trayRunSections(route.points,route,radiusM);
    if(trayCurveAboveCeiling(path,radiusM,ceilingM)){failure='above-ceiling';return;}
    if(span&&!traySpanFits(span,route,radiusM)){failure='outside-tray';return;}
    const obstacle=obstacles.hit(path,radiusM);
    if(!obstacle)return route;
    failure=obstacle.kind+'-interference';
    // Retry each used tray separately so an alternative can retain its feeders.
    for(const section of route.sections??[])blocked.add(section.trayId);
  };
  for(const candidate of new Set([lane,0,-lane,-.55,.55,-.9,.9])){
    const route=tryLane(candidate);
    if(route)return {route};
    if(failure==='no-start-tray'||failure==='no-end-tray'||failure==='disconnected-trays')break;
  }
  for(const id of blocked){
    const route=tryLane(0,new Set([id]));
    if(route)return {route};
  }
  return {failure};
}

/** Registered corridors replace the schematic backbone only. Cabinet collectors
 * and remote lane/breakout identities stay unbound; failed routes remain in the review record. */
export function trayCableRoutePaths(...args:[...Parameters<typeof rackCableRoutePaths>,networkPipes?:PipeNetwork,prims?:readonly Prim[]]){
  const [hall,,runs,trays]=args,legacy=rackCableRoutePaths(hall,args[1],runs,trays,args[4]),registered=(trays??[]).filter(t=>t.hallId===hall.id),network=new TrayRouteNetwork(registered),byRun=new Map(runs.map(r=>[r.id,r]));
  const obstacles=new CableObstacles(hall,args[1],args[5],args[6]);
  const failures:{runId:string;reason:string}[]=[];
  const racks=new Set(args[1].filter(e=>e.hallId===hall.id&&findCatalogItem(e.catalogId)?.category.endsWith('-rack')).map(e=>e.id));
  const local=new Set(args[1].filter(e=>e.hallId===hall.id).map(e=>e.id));
  const limit=traySampleLimit(legacy.paths.map(p=>p.count));
  const paths=legacy.paths.map(path=>{
    const run=byRun.get(path.runId),profile=cableJacketProfile(run?findCableType(run.cableTypeId):undefined);
    const from=path.points[0],to=path.points.at(-1)!;
    const start=run&&racks.has(local.has(run.fromId)?run.fromId:run.toId)?collectorPoint(from,hall,trays,obstacles.guides.get(local.has(run.fromId)?run.fromId:run.toId)):from;
    const end=run&&local.has(run.fromId)&&racks.has(run.toId)?collectorPoint(to,hall,trays,obstacles.guides.get(run.toId)):to;
    // A narrow intake may admit fewer visible jackets than the wider deck.
    // Recheck the swept envelope before drawing a smaller sample.
    let sampleCount=Math.min(limit,path.count);
    const plan=(n:number)=>{
      const envelopeM=trayBundleEnvelope(profile.radiusM,n);
      return {envelopeM,result:clearTrayRoute(network,obstacles,start,end,envelopeM,hall.clearHeight,run?.fabricKey,laneFor(path.runId))};
    };
    let {result,envelopeM}=plan(sampleCount);
    while(!result.route&&sampleCount>32){
      sampleCount=Math.max(32,Math.floor(sampleCount*.75));
      ({result,envelopeM}=plan(sampleCount));
    }
    const blocked=!result.route&&(!!registered.length||!!obstacles.hit(trayRunCurve(path.points),envelopeM));
    if(!result.route)failures.push({runId:path.runId,reason:result.failure??'unresolved'});
    return {...path,blocked,sampleCount,jacketRadiusM:profile.radiusM,envelopeM,registered:result.route,...(result.route?{points:result.route.points}:{})};
  });
  const record={schema:'aidc.tray-routing/1',hallId:hall.id,basis:'registered-centrelines/1',representation:'sampled-jackets-not-installed-cable-count',paths:paths.length,registeredPaths:paths.filter(p=>p.registered).length,fallbackPaths:failures.length,failures,invalidTrayIds:network.invalidTrayIds,maximumSampledStrands:TRAY_STRAND_LIMIT,diameterBasis:'shared-generic-cable-medium',physicalContinuity:'cabinet-collectors-and-breakouts-unbound'};
  return {...legacy,paths,record};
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
  return trayRunSections(points,registered,envelopeM).path;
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

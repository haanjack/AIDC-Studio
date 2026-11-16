import {TrayRouteNetwork,rackCableRoutePaths,findCableType,cableJacketProfile,type RegisteredTrayRoute} from '@aidc/core';
import * as T from 'three';
import {roundedPath} from './cableGeometry.ts';

export const TRAY_STRAND_LIMIT=32;
export function trayBundleEnvelope(radiusM:number,count:number){if(!Number.isFinite(radiusM)||radiusM<=0||!Number.isFinite(count)||count<1)throw new RangeError('Invalid tray jacket population');const n=Math.max(1,Math.min(TRAY_STRAND_LIMIT,Math.floor(count))),columns=Math.ceil(Math.sqrt(n)),rows=Math.ceil(n/columns),pitch=radiusM*2+.0005;return Math.hypot((columns-1)*pitch/2,(rows-1)*pitch/2)+radiusM;}
const laneFor=(id:string)=>{let value=2166136261;for(const c of id)value=Math.imul(value^c.charCodeAt(0),16777619);return((value>>>0)/4294967295*2-1)*.8;};
/** Registered corridors replace the schematic backbone only. Cabinet collectors
 * and remote lane/breakout identities stay unbound; failed routes remain visible. */
export function trayCableRoutePaths(...args:Parameters<typeof rackCableRoutePaths>){
  const [hall,,runs,trays]=args,legacy=rackCableRoutePaths(...args),registered=(trays??[]).filter(t=>t.hallId===hall.id),network=new TrayRouteNetwork(registered),byRun=new Map(runs.map(r=>[r.id,r]));
  const failures:{runId:string;reason:string}[]=[];
  const paths=legacy.paths.map(path=>{
    const run=byRun.get(path.runId),profile=cableJacketProfile(run?findCableType(run.cableTypeId):undefined),envelopeM=trayBundleEnvelope(profile.radiusM,path.count);
    const result=network.route(path.points[0],path.points.at(-1)!,{fabricKey:run?.fabricKey,radiusM:envelopeM,centerAboveDeckM:envelopeM+.009,ceilingM:hall.clearHeight,laneFraction:laneFor(path.runId)});
    if(!result.route)failures.push({runId:path.runId,reason:result.failure??'unresolved'});
    return {...path,jacketRadiusM:profile.radiusM,envelopeM,registered:result.route,...(result.route?{points:result.route.points}:{})};
  });
  const record={schema:'aidc.tray-routing/1',hallId:hall.id,basis:'registered-centrelines/1',representation:'sampled-jackets-not-installed-cable-count',paths:paths.length,registeredPaths:paths.filter(p=>p.registered).length,fallbackPaths:failures.length,failures,invalidTrayIds:network.invalidTrayIds,maximumSampledStrands:TRAY_STRAND_LIMIT,diameterBasis:'shared-generic-cable-medium',physicalContinuity:'cabinet-collectors-and-breakouts-unbound'};
  return {...legacy,paths,record};
}

/** Long intake curves replace tiny right-angle jogs at a projected attachment.
 * The backbone follows registered decks; this does not certify tray fittings. */
export function trayRunCurve(points:readonly {x:number;y:number;z:number}[],registered?:RegisteredTrayRoute){
  const v=(p:{x:number;y:number;z:number})=>new T.Vector3(p.x,p.z,-p.y);
  if(!registered||points.length<4)return roundedPath(points.map(v),.10);
  const middle=registered.centres.map(v),start=v(points[0]),end=v(points.at(-1)!);
  if(middle.length<2)return roundedPath(points.map(v),.10);
  const first=middle[1].clone().sub(middle[0]).normalize(),last=middle.at(-1)!.clone().sub(middle.at(-2)!).normalize(),entryStep=Math.min(.12,middle[1].distanceTo(middle[0])*.25),exitStep=Math.min(.12,middle.at(-1)!.distanceTo(middle.at(-2)!)*.25);
  middle[0].addScaledVector(first,entryStep);middle[middle.length-1].addScaledVector(last,-exitStep);
  const path=new T.CurvePath<T.Vector3>(),up=new T.Vector3(0,1,0),entry=middle[0],exit=middle.at(-1)!;
  path.add(new T.CubicBezierCurve3(start,start.clone().addScaledVector(up,Math.max(.02,(entry.y-start.y)*.55)),entry.clone().addScaledVector(first,-entryStep),entry));
  path.curves.push(...roundedPath(middle,.10).curves);
  path.add(new T.CubicBezierCurve3(exit,exit.clone().addScaledVector(last,exitStep),end.clone().addScaledVector(up,Math.max(.02,(exit.y-end.y)*.55)),end));
  return path;
}

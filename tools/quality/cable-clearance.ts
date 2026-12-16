import * as T from 'three';
import {cableSegmentDistanceSquared} from '../../apps/web/src/viewer/cablePathClearance.ts';
export {cableSegmentDistanceSquared} from '../../apps/web/src/viewer/cablePathClearance.ts';
export const CABLE_PLANNER_SOURCES=[
 'apps/web/src/viewer/rackComputePassages.ts',
 'apps/web/src/viewer/rackComputeFans.ts',
 'apps/web/src/viewer/rackServiceFans.ts',
 'apps/web/src/viewer/rackDensePassages.ts',
 'apps/web/src/viewer/rackNetworkRoutes.ts',
 'apps/web/src/viewer/rackNetworkProfile.ts',
 'apps/web/src/viewer/rackNetworkLocalCords.ts',
 'apps/web/src/viewer/fanSampleCache.ts',
 'apps/web/src/viewer/rackCableGeometry.ts',
 'apps/web/src/viewer/cableGeometry.ts',
 'apps/web/src/viewer/cableSurfaceUV.ts',
 'apps/web/src/viewer/cablePathClearance.ts',
 'apps/web/src/viewer/physicalRackJackets.ts',
 'apps/web/src/viewer/rackServicePassages.ts',
 'apps/web/src/viewer/cableReservations.ts',
 'apps/web/src/viewer/rackLocalCords.ts',
 'apps/web/src/viewer/rackRoofRouting.ts',
 'apps/web/src/viewer/rackDetailModel.ts',
 'apps/web/src/viewer/rackCableSupports.ts',
 'apps/web/src/viewer/rackBundleTies.ts',
 'apps/web/src/viewer/rackFrontBundles.ts',
 'apps/web/src/viewer/rackJacketShading.ts',
 'apps/web/src/viewer/cableLaneAssignment.ts',
 'packages/core/src/layout/rackDevices.ts',
 'packages/core/src/engines/rackCableView.ts',
 'packages/core/src/layout/rackPortPanel.ts',
 'packages/core/src/layout/serverChassis.ts',
 'apps/web/src/viewer/compactHostRelief.ts',
 'apps/web/src/viewer/serverServiceConnectors.ts',
 'apps/web/src/viewer/serverRearService.ts',
 'apps/web/src/viewer/Equipment.tsx',
 'apps/web/src/viewer/RackCableDrops.tsx',
 'packages/core/src/layout/compactServerChassis.ts',
 'packages/core/src/layout/rackContents.ts',
 'packages/core/src/catalog/catalog.ts',
 'packages/core/src/catalog/seeds/std-compute-network.ts',
 'packages/core/src/model/types.ts',
 'packages/core/src/catalog/seeds/std-classification.ts',
 'packages/core/src/engines/links.ts',
 'packages/core/src/layout/rackMounting.ts',
 'apps/web/src/viewer/rackMountingHardware.ts',
 'apps/web/src/viewer/rackMountingModel.ts',
 'apps/web/src/viewer/hybridGpuRelief.ts',
 'apps/web/src/viewer/rackBlanking.ts',
] as const;

export const CABLE_SECTION_ROLES=['service-fan','side-return','manager-transition','vertical-manager','roof-collector','local-patch','legacy-tail','unclassified'] as const;
export type CableSectionRole=typeof CABLE_SECTION_ROLES[number];
export interface CableTrace {key:string;rackId:string;radiusM:number;path:T.Curve<T.Vector3>;port?:string;attachment?:string;roofMinY?:number;sectionRoles?:readonly CableSectionRole[]}
type Segment={a:T.Vector3;b:T.Vector3;lo:T.Vector3;hi:T.Vector3;owner:number;section:number};
const flatten=(c:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>c instanceof T.CurvePath?c.curves.flatMap(flatten):[c];
function curvatureRadius(curve:T.Curve<T.Vector3>,t:number){
 let first:T.Vector3,second:T.Vector3;
 if(curve instanceof T.QuadraticBezierCurve3){
  first=curve.v1.clone().sub(curve.v0).multiplyScalar(2*(1-t)).addScaledVector(curve.v2.clone().sub(curve.v1),2*t);
  second=curve.v2.clone().add(curve.v0).addScaledVector(curve.v1,-2).multiplyScalar(2);
 }else if(curve instanceof T.CubicBezierCurve3){
  first=curve.v1.clone().sub(curve.v0).multiplyScalar(3*(1-t)**2).addScaledVector(curve.v2.clone().sub(curve.v1),6*t*(1-t)).addScaledVector(curve.v3.clone().sub(curve.v2),3*t*t);
  second=curve.v2.clone().add(curve.v0).addScaledVector(curve.v1,-2).multiplyScalar(6*(1-t)).addScaledVector(curve.v3.clone().add(curve.v1).addScaledVector(curve.v2,-2),6*t);
 }else{
  const e=1e-5,a=curve.getPoint(t-e),b=curve.getPoint(t),c=curve.getPoint(t+e);
  first=c.clone().sub(a).multiplyScalar(.5/e);second=c.clone().add(a).addScaledVector(b,-2).multiplyScalar(1/e**2);
 }
 const cross=first.clone().cross(second).length();return cross<1e-15?Infinity:first.length()**3/cross;
}
/** Curvature samples are geometry diagnostics. No generic radius is promoted to
 * a manufacturer limit, and centreline/inside radius are recorded separately. */
export function auditCableBends(traces:readonly CableTrace[]){
 type Minimum={centerlineRadiusM:number;insideRadiusM:number;insideRadiusToDiameter:number;rackId:string;port?:string;key:string;section:number;t:number;point:number[]};
 let minimum:Minimum|null=null,minimumTangentDot=1,discontinuousJoins=0,nonFiniteSamples=0,samples=0;
 const byAttachment:Record<string,Minimum>={};
 for(const trace of traces){
  if(!Number.isFinite(trace.path.getLength())||trace.path.getLength()<=1e-9)throw new Error(`Unmeasurable cable path: ${trace.key}`);
  const curves=flatten(trace.path).filter(c=>c.getLength()>1e-9);
  for(const [section,curve]of curves.entries()){
   if(section){const dot=curves[section-1].getTangent(1).dot(curve.getTangent(0));if(!Number.isFinite(dot))nonFiniteSamples++;else{minimumTangentDot=Math.min(minimumTangentDot,dot);if(dot<Math.cos(Math.PI/180))discontinuousJoins++;}}
   if(curve instanceof T.LineCurve3)continue;
   for(let k=1;k<100;k++){
    const t=k/100,radius=curvatureRadius(curve,t);samples++;
    if(Number.isNaN(radius)||radius<0){nonFiniteSamples++;continue;}if(!Number.isFinite(radius))continue;
    const inside=radius-trace.radiusM,ratio=inside/(2*trace.radiusM),measurement={centerlineRadiusM:radius,insideRadiusM:inside,insideRadiusToDiameter:ratio,rackId:trace.rackId,port:trace.port,key:trace.key,section,t,point:curve.getPoint(t).toArray()};
    if(!minimum||ratio<minimum.insideRadiusToDiameter)minimum=measurement;
    const kind=trace.attachment??'unknown';if(!byAttachment[kind]||ratio<byAttachment[kind].insideRadiusToDiameter)byAttachment[kind]=measurement;
   }
  }
 }
 return {samples,continuityPass:traces.length>0&&discontinuousJoins===0&&nonFiniteSamples===0,minimumTangentDot,maxJoinAngleDeg:Math.acos(T.MathUtils.clamp(minimumTangentDot,-1,1))*180/Math.PI,discontinuousJoins,nonFiniteSamples,minimum,byAttachment,manufacturerLimitsVerified:false,scope:'Curvature samples within each component and tangent continuity at nonzero component joins. Curvature endpoints/cusps and all possible layouts are not certified. Inside radius equals centreline radius minus jacket radius.'};
}
export function auditCableClearance(traces:readonly CableTrace[],options:{curveStepM?:number;straightStepM?:number;toleranceM?:number;witnessLimit?:number}={}){
 const curveStepM=options.curveStepM??.002,straightStepM=options.straightStepM??.02,toleranceM=options.toleranceM??.0002,witnessLimit=options.witnessLimit??32;
 if(![curveStepM,straightStepM].every(v=>Number.isFinite(v)&&v>0)||!Number.isFinite(toleranceM)||toleranceM<0||!Number.isInteger(witnessLimit)||witnessLimit<0)throw new RangeError('Invalid cable audit resolution');
 if(new Set(traces.map(t=>t.key)).size!==traces.length)throw new Error('Audit traces must identify distinct physical jackets');
 if(traces.some(t=>!Number.isFinite(t.radiusM)||t.radiusM<=0))throw new RangeError('Invalid jacket radius');
 if(traces.some(t=>!Number.isFinite(t.path.getLength())||t.path.getLength()<=1e-9))throw new Error('Unmeasurable cable path');
 if(traces.some(t=>t.sectionRoles&&(t.sectionRoles.length!==flatten(t.path).length||t.sectionRoles.some(role=>!CABLE_SECTION_ROLES.includes(role)))))throw new Error('Cable section roles must match every curve component');
 const cell=traces.reduce((value,t)=>Math.max(value,t.radiusM*2),.025),grid=new Map<string,number[]>(),segments:Segment[]=[];
 type Contact={a:number;b:number;gapM:number;point:[number,number,number];sectionA:number;sectionB:number;zone:'roof'|'service-or-manager'};
 const contacts=new Map<string,Contact>();let testedPairs=0,minGapM:number|null=null;
 for(const [owner,trace]of traces.entries())for(const [section,curve]of flatten(trace.path).entries()){
  const step=curve instanceof T.LineCurve3?straightStepM:curveStepM,points=curve.getPoints(Math.max(1,Math.ceil(curve.getLength()/step)));
  for(let k=1;k<points.length;k++){
   const a=points[k-1],b=points[k],lo=a.clone().min(b).addScalar(-trace.radiusM),hi=a.clone().max(b).addScalar(trace.radiusM),keys:string[]=[],seen=new Set<number>();
   if(![...a.toArray(),...b.toArray()].every(Number.isFinite))throw new Error(`Non-finite cable path: ${trace.key}`);
   for(let x=Math.floor(lo.x/cell);x<=Math.floor(hi.x/cell);x++)for(let y=Math.floor(lo.y/cell);y<=Math.floor(hi.y/cell);y++)for(let z=Math.floor(lo.z/cell);z<=Math.floor(hi.z/cell);z++){
    const key=JSON.stringify([trace.rackId,x,y,z]);keys.push(key);for(const i of grid.get(key)??[])seen.add(i);
   }
   for(const index of seen){
    const prior=segments[index];if(prior.owner===owner)continue;
    // AABB overlap is only a broad phase; a segment distance establishes contact.
    if(lo.x>prior.hi.x||hi.x<prior.lo.x||lo.y>prior.hi.y||hi.y<prior.lo.y||lo.z>prior.hi.z||hi.z<prior.lo.z)continue;
    const other=traces[prior.owner],hit=cableSegmentDistanceSquared(a,b,prior.a,prior.b),gapM=Math.sqrt(hit.distanceSquared)-trace.radiusM-other.radiusM;testedPairs++;
    minGapM=minGapM===null?gapM:Math.min(minGapM,gapM);
    if(gapM>=-toleranceM)continue;
    const key=JSON.stringify([prior.owner,owner]),old=contacts.get(key);if(old&&old.gapM<=gapM)continue;
    const point=a.clone().lerp(b,hit.s).add(prior.a.clone().lerp(prior.b,hit.t)).multiplyScalar(.5).toArray() as [number,number,number];
    contacts.set(key,{a:owner,b:prior.owner,gapM,point,sectionA:section,sectionB:prior.section,zone:point[1]>Math.max(trace.roofMinY??Infinity,other.roofMinY??Infinity)?'roof':'service-or-manager'});
   }
   const index=segments.push({a,b,lo,hi,owner,section})-1;for(const key of keys){const bucket=grid.get(key)??[];bucket.push(index);grid.set(key,bucket);}
  }
 }
 const sorted=[...contacts.values()].sort((a,b)=>a.gapM-b.gapM||a.a-b.a||a.b-b.b),byRack:Record<string,number>={},byZone={roof:0,'service-or-manager':0},bySectionPair:Record<string,number>={};
 const sectionRole=(owner:number,section:number)=>traces[owner].sectionRoles?.[section]??'unclassified';
 for(const contact of sorted){const id=traces[contact.a].rackId;byRack[id]=(byRack[id]??0)+1;byZone[contact.zone]++;const pair=[sectionRole(contact.a,contact.sectionA),sectionRole(contact.b,contact.sectionB)].sort().join(' / ');bySectionPair[pair]=(bySectionPair[pair]??0)+1;}
 const identify=(i:number)=>({key:traces[i].key,rackId:traces[i].rackId,port:traces[i].port,radiusM:traces[i].radiusM});
 const witness=(c:Contact)=>({...c,a:identify(c.a),b:identify(c.b),sectionRoleA:sectionRole(c.a,c.sectionA),sectionRoleB:sectionRole(c.b,c.sectionB)}),perRack=new Map<string,Contact>();
 for(const c of sorted)if(!perRack.has(traces[c.a].rackId))perRack.set(traces[c.a].rackId,c);
 return {schema:'aidc.cable-clearance/1',representation:'sampled-centreline-capsules',coordinates:'scene-Y-up',sampledSeparationPass:traces.length>0&&contacts.size===0,jackets:traces.length,segments:segments.length,testedSegmentPairs:testedPairs,curveStepM,straightStepM,toleranceM,minCandidateGapM:minGapM,penetratingJacketPairs:contacts.size,byRack,byZone,bySectionPair,sectionPairBasis:'Worst sampled penetration per distinct physical pair; other contacts of the same pair may involve other sections.',witnesses:sorted.slice(0,witnessLimit).map(witness),rackWitnesses:[...perRack.values()].map(witness),scope:'Distinct jackets within each rack. Sampled curves and circular capsule envelopes; not continuous curve or mesh intersection proof. Excludes self-intersections, different racks, parent tray trunks, equipment/supports and manufacturer bend limits.'};
}

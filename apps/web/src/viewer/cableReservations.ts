import * as T from 'three';
import {cableCapsulePoints} from './cableGeometry.ts';
import {cableSegmentDistanceSquared} from './cablePathClearance.ts';
type CellKey=number|string;
export type CableReservationSegment={owner:string;a:T.Vector3;b:T.Vector3;r:number;lo:T.Vector3;hi:T.Vector3;cells?:CellKey[]};
type Segment=CableReservationSegment;
export class CableReservations{
 constructor(private readonly cell=.025){}
 private bins=new Map<CellKey,Segment[]>();
 private keys(s:Segment){
  if(s.cells)return s.cells;const keys:CellKey[]=[];
  for(let x=Math.floor(s.lo.x/this.cell);x<=Math.floor(s.hi.x/this.cell);x++)for(let y=Math.floor(s.lo.y/this.cell);y<=Math.floor(s.hi.y/this.cell);y++)for(let z=Math.floor(s.lo.z/this.cell);z<=Math.floor(s.hi.z/this.cell);z++)keys.push(x>=-32768&&x<32768&&y>=-32768&&y<32768&&z>=-32768&&z<32768?(x+32768)+65536*(y+32768)+4294967296*(z+32768):`${x},${y},${z}`);
  // Capsule bounds never change. Cache broad-phase cells, including a string
  // fallback beyond the exact 48-bit packed coordinate range.
  return s.cells=keys;
 }
 clear(s:Segment){
  // A short capsule touches very few bins. Repeating a bounds check on a
  // shared boundary is cheaper than building a Set for every trial segment.
  for(const key of this.keys(s))for(const p of this.bins.get(key)??[]){
   if(s.lo.x>p.hi.x||s.hi.x<p.lo.x||s.lo.y>p.hi.y||s.hi.y<p.lo.y||s.lo.z>p.hi.z||s.hi.z<p.lo.z||p.owner===s.owner)continue;
   if(cableSegmentDistanceSquared(s.a,s.b,p.a,p.b).distanceSquared<(s.r+p.r)**2)return false;
  }
  return true;
 }
 // Prefer short, shallow contacts to co-linear runs through the same
 // volume when no wholly free tray lane remains.
 overlap(list:Segment[],limit=Infinity){
  let score=0;
  for(const s of list){
   let worst=0;
   for(const key of this.keys(s))for(const p of this.bins.get(key)??[]){
    if(s.lo.x>p.hi.x||s.hi.x<p.lo.x||s.lo.y>p.hi.y||s.hi.y<p.lo.y||s.lo.z>p.hi.z||s.hi.z<p.lo.z||p.owner===s.owner)continue;
    const d=cableSegmentDistanceSquared(s.a,s.b,p.a,p.b).distanceSquared;
    if(d<(s.r+p.r)**2)worst=Math.max(worst,s.r+p.r-Math.sqrt(d));
   }
   score+=worst*s.a.distanceTo(s.b);
   if(score>limit)break;
  }
  return score;
 }
 sample(curves:readonly T.Curve<T.Vector3>[],owner:string,radius:number,check=false){
  const list:Segment[]=[];for(const c of curves){const points=cableCapsulePoints(c,.00005,this.cell);for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],r=radius+.00015,s={owner,a,b,r,lo:a.clone().min(b).addScalar(-r),hi:a.clone().max(b).addScalar(r)};if(check&&!this.clear(s))return null;list.push(s);}}return list;
 }
 add(list:Segment[]){for(const s of list)for(const key of this.keys(s)){const bin=this.bins.get(key)??[];bin.push(s);this.bins.set(key,bin);}}
 remove(list:Segment[]){const removed=new Set(list),keys=new Set(list.flatMap(s=>this.keys(s)));for(const key of keys){const bin=this.bins.get(key)!.filter(s=>!removed.has(s));if(bin.length)this.bins.set(key,bin);else this.bins.delete(key);}}
 clearList(list:Segment[]){return list.every(s=>this.clear(s));}
 conflicts(list:Segment[],limit=Infinity){const owners=new Set<string>();for(const s of list){const seen=new Set<Segment>();for(const key of this.keys(s))for(const p of this.bins.get(key)??[]){if(p.owner===s.owner||owners.has(p.owner)||seen.has(p))continue;seen.add(p);if(s.lo.x>p.hi.x||s.hi.x<p.lo.x||s.lo.y>p.hi.y||s.hi.y<p.lo.y||s.lo.z>p.hi.z||s.hi.z<p.lo.z)continue;if(cableSegmentDistanceSquared(s.a,s.b,p.a,p.b).distanceSquared<(s.r+p.r)**2){owners.add(p.owner);if(owners.size>=limit)return owners;}}}return owners;}
 fork(){const next=new CableReservations(this.cell);next.bins=new Map([...this.bins].map(([key,bin])=>[key,[...bin]]));return next;}
}

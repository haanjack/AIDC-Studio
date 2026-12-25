import * as T from 'three';
import {cableSegmentDistanceSquared} from './cablePathClearance.ts';
import type {CableObstacles} from './cableObstacles.ts';

type V=T.Vector3;
export type Sweep={points:V[];radius:number;floor?:Float64Array;limits?:T.Box3[];slidingStart?:boolean};
type Chord={id:number;a:V;b:V;i:number;lo:V;hi:V;stamp:number;line:Sweep;dirty:number;bins:Chord[][];lower:V;upper:V};

/** Project finite chord contacts onto their neighbours. The first and last
 * points stay pinned to the assigned slots, except a sliding cuff outlet. Only re-index the affected
 * chords, so distant trays and straight parallel sections leave the solve. */
export function separateSweeps(lines:Sweep[],mode:'bundle'|'jacket',hardware?:CableObstacles){
 const bundled=mode==='bundle';
 const guard=hardware?.jacketGuard();
 const cell=bundled ? .048 : .009,skirt=bundled ? .001 : .0001;
 const grid=new Map<number,Chord[]>(),segments:Chord[]=[];
 let dirty:Chord[]=[];
 const index=(s:Chord)=>{
  const {a,b,line:{radius},lo,hi}=s,r=radius+skirt;
  lo.copy(a).min(b).addScalar(-r);hi.copy(a).max(b).addScalar(r);
  const x0=Math.floor(lo.x/cell),x1=Math.floor(hi.x/cell),y0=Math.floor(lo.y/cell),y1=Math.floor(hi.y/cell),z0=Math.floor(lo.z/cell),z1=Math.floor(hi.z/cell);
  if(x0===s.lower.x&&y0===s.lower.y&&z0===s.lower.z&&x1===s.upper.x&&y1===s.upper.y&&z1===s.upper.z)return;
  s.lower.set(x0,y0,z0);s.upper.set(x1,y1,z1);
  for(const bin of s.bins){
   const i=bin.indexOf(s);
   bin[i]=bin[bin.length-1];bin.pop();
  }
  s.bins.length=0;
  for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)for(let z=z0;z<=z1;z++){
   const key=(x*73856093^y*19349663^z*83492791);
   const bin=grid.get(key)??[];
   if(!bin.length)grid.set(key,bin);
   bin.push(s);s.bins.push(bin);
  }
 };
 const v=()=>new T.Vector3();
 for(const line of lines){
  for(let i=0;i+1<line.points.length;i++){
   const s={line,i,id:segments.length,a:line.points[i],b:line.points[i+1],stamp:-1,bins:[],lower:new T.Vector3(Infinity,0,0),upper:v(),dirty:0,lo:v(),hi:v()};
   segments.push(s);dirty.push(s);index(s);
  }
 }
 const delta=v(),q=v();
 const reference=bundled?new Map(lines.map(l=>[l,l.points.map(p=>p.clone())])):undefined;
 let stamp=0,pass=0;
 function shift(s:Chord,t:number,scale:number,reach:number){
  const {line:{points,limits},i,id}=s;
  for(let k=Math.max(s.line.slidingStart?0:1,i-reach);k<=Math.min(points.length-2,i+reach+1);k++){
   const w=(k-i-t)/(reach+1.32);
   if(Math.abs(w)>=1)continue;
   const p=points[k];
   let weight=scale*(1-w*w)**2;
   if(!bundled&&pass<16){
    const edge=s.line.slidingStart?points.length-1-k:Math.min(k,points.length-1-k);
    weight*=Math.min(1,edge/(reach+2));
   }
   p.addScaledVector(delta,weight);
   if(reference){
    const ref=reference.get(s.line)!;
    q.subVectors(ref[k+1],ref[k-1]).normalize();
    p.addScaledVector(q,-weight*q.dot(delta));
   }
   if(limits)p.clamp(limits[k].min,limits[k].max);
   if(s.line.floor)p.y=Math.max(p.y,s.line.floor[k]);
   for(let j=id+k-i-(k?1:0);j<=id+k-i;j++){
    const m=segments[j];
    if(m.dirty<=pass){m.dirty=pass+1;dirty.push(m);}
   }
  }
 }
 // The coarse pass deliberately stops early. Keep the centreline smooth,
 // then let the fine pass work on the few remaining, tightly packed bends.
 // A rack throat can have hundreds of pinned neighbours. Only the
 // still-touching chords participate in the additional local passes.
 const maxIterations=bundled?26:hardware?1536:768;
 for(;pass<maxIterations&&dirty.length;pass++){
  const active=dirty;dirty=[];
  for(const s of active){
   stamp++;
   const {a,b,line,lo,hi}=s;
   if(guard?.(a,b,line.radius,delta,s.i===0||s.i===line.points.length-2))shift(s,.5,pass<24?1.1:.72,pass<8?3:pass<24?1:0);
   for(const bin of s.bins)for(const other of bin){
    if(other.stamp===stamp||line===other.line||other.dirty===pass&&s.id>other.id)continue;
    other.stamp=stamp;
    if(lo.x>other.hi.x||hi.x<other.lo.x||lo.y>other.hi.y||hi.y<other.lo.y||lo.z>other.hi.z||hi.z<other.lo.z)continue;
    const {a:c,b:d}=other;
    const gap=line.radius+other.line.radius+skirt;
    const hit=cableSegmentDistanceSquared(a,b,c,d);
    if(hit.distanceSquared>=(gap-skirt*.35)**2)continue;
    const dist=Math.sqrt(hit.distanceSquared);
    delta.lerpVectors(a,b,hit.s).sub(q.lerpVectors(c,d,hit.t));
    if(dist<1e-10){
     delta.subVectors(a,b).cross(q.subVectors(d,c));
     if(delta.lengthSq()<1e-20){
      q.subVectors(a,b).normalize();
      delta.set(Math.abs(q.x)<.8?1:0,0,Math.abs(q.x)<.8?0:1).cross(q);
     }
    }
    // Start with a broad correction, then damp the last localized
    // contacts so that neighbouring jackets do not keep swapping sides.
    const gain=bundled ? .34 : pass<20 ? .6 : pass<148 ? .79 : pass<384 ? .54 : .32;
    delta.setLength((gap-dist)*gain);
    const reach=pass<5?3:pass<12?2:pass<20?1:0;
    shift(s,hit.s,1,reach);shift(other,hit.t,-1,reach);
   }
  }
  if(reference){
   const w=pass<15 ? .58 : .38;
   for(const s of dirty){
    const {i:k,line:{points,limits}}=s,ref=reference.get(s.line)!;
    if(!k)continue;
    const a=ref[k-1].distanceTo(ref[k]),b=ref[k+1].distanceTo(ref[k]);
    q.lerpVectors(points[k-1],points[k+1],a/(a+b)).sub(delta.lerpVectors(ref[k-1],ref[k+1],a/(a+b))).add(ref[k]);
    points[k].lerp(q,w);
    if(limits)points[k].clamp(limits[k].min,limits[k].max);
   }
  }
  for(const s of dirty)index(s);
 }

 // Very short chords on the inside of a bend can fold back after packing.
 // Relax a sharp vertex only if BOTH new chords still clear every jacket
 // and the hardware. Reindex immediately so subsequent moves see the change.
 if(bundled)return;
 const clear=(s:Chord)=>{
  const {a,b,line}=s;
  if(guard?.(a,b,line.radius,delta,s.i===0||s.i===line.points.length-2))return false;
  const check=++stamp;
  for(const bin of s.bins)for(const t of bin){
   if(t.line===line||t.stamp===check)continue;
   t.stamp=check;
   if(cableSegmentDistanceSquared(a,b,t.a,t.b).distanceSquared<(line.radius+t.line.radius+.000005)**2)return false;
  }
  return true;
 };
 const old=v(),target=v();
 let candidates:Iterable<Chord>=segments;
 for(let pass=0;pass<6;pass++){
  const retry=new Set<Chord>();
  for(const s of candidates){
   const {line,i,a,b}=s;
   if(i+2>=line.points.length)continue;
   const next=segments[s.id+1],c=next.b;
   const left=delta.subVectors(b,a),right=q.subVectors(c,b);
   if(left.dot(right)>=.72*Math.sqrt(left.lengthSq()*right.lengthSq()))continue;
   old.copy(b);
   target.lerpVectors(a,c,.5).sub(b).clampLength(0,.003).add(b);
   if(line.limits)line.limits[i+1].clampPoint(target,target);
   for(const fraction of [1,.65,.4,.2,.1,0]){
    b.lerpVectors(old,target,fraction);
    if(line.floor)b.y=Math.max(b.y,line.floor[i+1]);
    index(s);index(next);
    if(!fraction)break;
    if(clear(s)&&clear(next)){
     if(i)retry.add(segments[s.id-1]);
     retry.add(s);retry.add(next);
     break;
    }
   }
  }
  if(!retry.size)break;
  candidates=retry;
 }
}

import * as T from 'three';
import {CableReservations,type CableReservationSegment as Segment} from './cableReservations.ts';

type Packed={owner:string;radius:number;coordinates?:Float64Array;raw?:Segment[];pins:number;live?:Segment[]};
/** Immutable candidate samples retain full Float64 precision. Compact only
 * larger searches; active reservations pin their exact segment identities. */
export class FanSampleCache{
 private recent=new Map<Packed,Segment[]>();
 private references=new WeakMap<Segment[],Packed>();
 private packedBytes=0;
 private pending:Packed[]=[];
 private segments=0;
 private compact=false;
 constructor(private limit=256,private compactAfterSegments=131072){if(!Number.isInteger(limit)||limit<1||!Number.isInteger(compactAfterSegments)||compactAfterSegments<0)throw new RangeError('Invalid fan sample budget');}
 private remember(ref:Packed,list:Segment[]){this.recent.delete(ref);this.recent.set(ref,list);if(this.recent.size>this.limit)this.recent.delete(this.recent.keys().next().value!);}
 private read(ref:Packed){
  if(ref.live)return ref.live;if(ref.raw)return ref.raw;let list=this.recent.get(ref);
  if(!list){const data=ref.coordinates!;list=[];for(let i=0;i<data.length;i+=6){const a=new T.Vector3().fromArray(data,i),b=new T.Vector3().fromArray(data,i+3),r=ref.radius;list.push({owner:ref.owner,a,b,r,lo:a.clone().min(b).addScalar(-r),hi:a.clone().max(b).addScalar(r)});}this.references.set(list,ref);}
  this.remember(ref,list);return list;
 }
 private pack(ref:Packed){const list=ref.raw!,coordinates=new Float64Array(list.length*6);for(const[i,s]of list.entries())coordinates.set([s.a.x,s.a.y,s.a.z,s.b.x,s.b.y,s.b.z],i*6);ref.coordinates=coordinates;ref.raw=undefined;this.packedBytes+=coordinates.byteLength;this.remember(ref,list);}
 wrap<P extends object>(candidate:P,list:Segment[]):P&{readonly samples:Segment[]}{
  if(!list.length||this.references.has(list))throw new Error('Fan samples must be a new nonempty batch');
  const owner=list[0].owner,radius=list[0].r;
  for(const s of list){
   if(s.owner!==owner||s.r!==radius||!Number.isFinite(s.r)||s.r<=0)throw new Error('Fan samples require one owner and radius');
   const values=[s.a.x,s.a.y,s.a.z,s.b.x,s.b.y,s.b.z];if(!values.every(Number.isFinite))throw new Error('Non-finite fan sample');
   for(const axis of ['x','y','z'] as const)if(s.lo[axis]!==Math.min(s.a[axis],s.b[axis])-s.r||s.hi[axis]!==Math.max(s.a[axis],s.b[axis])+s.r)throw new Error('Fan sample bounds differ from their capsules');
  }
  const ref:Packed={owner,radius,raw:list,pins:0};this.references.set(list,ref);this.segments+=list.length;
  if(this.compact)this.pack(ref);else{this.pending.push(ref);if(this.segments>this.compactAfterSegments){this.compact=true;for(const pending of this.pending)this.pack(pending);this.pending=[];}}
  return Object.defineProperty(candidate,'samples',{enumerable:true,get:()=>this.read(ref)}) as P&{readonly samples:Segment[]};
 }
 pin(list:Segment[]){const ref=this.references.get(list);if(!ref)return;if(ref.pins&&ref.live!==list)throw new Error('Active fan sample identity changed');ref.pins++;ref.live=list;}
 unpin(list:Segment[]){const ref=this.references.get(list);if(!ref)return;if(ref.live!==list||ref.pins<1)throw new Error('Unbalanced fan sample reservation');if(!--ref.pins)ref.live=undefined;}
 clear(){this.recent.clear();}
 get statistics(){return {packedBytes:this.packedBytes,residentCandidates:this.recent.size,residentLimit:this.limit,compact:this.compact,segments:this.segments};}
}

/** Pin candidates while they belong to a search space, including retained trial
 * spaces. Removing a candidate uses the same objects that were inserted. */
export class FanReservationSpace{
 constructor(private cache:FanSampleCache,private core=new CableReservations(),private active=new Set<Segment[]>()){for(const list of active)cache.pin(list);}
 sample(...args:Parameters<CableReservations['sample']>){return this.core.sample(...args);}
 add(list:Segment[]){this.core.add(list);if(!this.active.has(list)){this.active.add(list);this.cache.pin(list);}}
 remove(list:Segment[]){this.core.remove(list);if(this.active.delete(list))this.cache.unpin(list);}
 conflicts(...args:Parameters<CableReservations['conflicts']>){return this.core.conflicts(...args);}
 clearList(list:Segment[]){return this.core.clearList(list);}
 fork(){return new FanReservationSpace(this.cache,this.core.fork(),new Set(this.active));}
 dispose(){for(const list of this.active)this.cache.unpin(list);this.active.clear();this.core=new CableReservations();}
}
